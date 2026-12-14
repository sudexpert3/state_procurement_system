from decimal import Decimal

from django.db import transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from core.choices import PlanItemStatus
from procurement.models import FunctionalCode, ProgramCode, BudgetCosts, ExternalEconomicCode, PlanShare
from procurement.services.code_normalization import (
    normalize_functional_code, normalize_economic_code, normalize_program_code,
)

from .internalEconomicClassifier import InternalEconomicClassifierSerializer
from .externalEconomicCode import ExternalEconomicCodeSerializer
from .functionalCode import FunctionalCodeSerializer
from .programCode import ProgramCodeSerializer
from .planShare import PlanShareForBudgetCustSerializer

# =====================================================================
# 1. СЕРИАЛИЗАТОР ИМПОРТА (для парсинга goszakupki.by)
# =====================================================================
class BudgetCostsImportSerializer(serializers.ModelSerializer):
    """Используется для POST/каскадного импорта 'сырых' финансовых данных из ИС Тендеры"""
    # functional_code/economic_code/program_code от goszakupki.by нормализуются до канонической
    # формы с ведущими нулями в to_internal_value() (см. procurement/services/code_normalization.py)
    # ПЕРЕД связыванием со справочником в validate() — иначе "сжатый" и канонический варианты
    # одного и того же кода плодили бы в справочнике два разных объекта.

    class Meta:
        model = BudgetCosts
        fields = [
            "purchases_items_id", "cost", "functional_code", 'functional_class', "department_code",
            "economic_code", 'economic_class', "program_code", 'program_class', "budget_code", "budget_code_name",
            "unk", "tk_id", "year", "plan_item", "status", "internal_economic_class", "internal_economic_section",
            "internal_economic_subsection", "internal_economic_kind", "internal_economic_article", 'created_at', 'changed_at',
        ]

        extra_kwargs = {
            'plan_item': {'required': False},
            'status': {'required': False},
            'created_at': {'required': False},
            'changed_at': {'required': False},
            'functional_class': {'required': False, 'allow_null': True},
            'economic_class': {'required': False, 'allow_null': True},
            'program_class': {'required': False, 'allow_null': True},
            'internal_economic_class': {'required': False, 'allow_null': True},
            'internal_economic_section': {'required': False, 'allow_null': True},
            'internal_economic_subsection': {'required': False, 'allow_null': True},
            'internal_economic_kind': {'required': False, 'allow_null': True},
            'internal_economic_article': {'required': False, 'allow_null': True},
        }


    def to_internal_value(self, data):
        """ Очистка сырых данных, полученных от goszakupki.by """
        if not isinstance(data, dict):
            return super().to_internal_value(data)

        raw_data = data.copy()
        # 2026-11-06, попутно найдено тестом на нормализацию кодов (см. CodeNormalizationTestCase):
        # `else`-ветка безусловно лезла в raw_data[field] — если поле физически отсутствовало
        # в payload (не просто null, а ключа не было вовсе), падало KeyError. На живой синхронизации
        # с goszakupki.by не проявлялось (там словарь строится из полного ответа API по
        # doc/api.yaml, ключ всегда присутствует хотя бы как null), но это по факту случайность
        # формы входных данных, не гарантия контракта — пропускаем действительно отсутствующие поля,
        # оставляя их отсутствующими (DRF применит дефолт модели), а не выдумываем для них значение.
        for field in ['functional_code', 'department_code', 'economic_code', 'program_code', 'budget_code_name', 'unk']:
            if field not in raw_data:
                continue
            if raw_data[field] is None or str(raw_data[field]).strip() == "":
                raw_data[field] = None
            else:
                raw_data[field] = str(raw_data[field]).strip()

        # Страхуем входящие числовые поля, если API прислало их в виде текста
        for decimal_field in ['cost']:
            if decimal_field in raw_data and isinstance(raw_data[decimal_field], str):
                raw_data[decimal_field] = raw_data[decimal_field].replace(',', '.').strip()

        # 2026-11-06 (см. CurrentStatus.md Этап 4.6, жалоба фронтенда на дублирующиеся
        # коды в справочниках): раньше здесь был жёсткий список точных строк-замен —
        # ловил только уже встреченные вручную варианты, любой новый невиданный "сжатый"
        # вариант (без ведущих нулей в группе) создавал бы ещё один дубль справочника.
        # Заменено на общее правило по ширине групп (procurement/services/code_normalization.py) —
        # работает для любого кода нужного формата, а не только для тех, что уже видели.
        if raw_data.get('functional_code'):
            raw_data['functional_code'] = normalize_functional_code(raw_data['functional_code'])

        if raw_data.get('economic_code'):
            raw_data['economic_code'] = normalize_economic_code(raw_data['economic_code'])

        if raw_data.get('program_code'):
            raw_data['program_code'] = normalize_program_code(raw_data['program_code'])

        return super().to_internal_value(raw_data)

    def validate(self, attrs):
        """ Автоматическое связывание со справочниками.
           Превращает сырые коды Минфина в полноценные объекты СУБД PostgreSQL.
        """

        raw_func_code = attrs.get("functional_code", None)
        if raw_func_code:
            func_obj, _ = FunctionalCode.objects.get_or_create(
                code_api=raw_func_code,
                defaults={"description": f"Новый код из API: {raw_func_code}", "is_active": True}
            )
            attrs["functional_class"] = func_obj

        raw_prog_code = attrs.get("program_code", None)
        if raw_prog_code:
            prog_obj, _ = ProgramCode.objects.get_or_create(
                code_api=raw_prog_code,
                defaults={"description": f"Новый код из API: {raw_prog_code}", "is_active": True}
            )
            attrs["program_class"] = prog_obj

        raw_econ_code = attrs.get("economic_code", None)
        if raw_econ_code:
            econ_obj, _ = ExternalEconomicCode.objects.get_or_create(
                code_api=raw_econ_code,
                defaults={"description": f"Новый код из API: {raw_econ_code}", "is_active": True}
            )
            attrs["economic_class"] = econ_obj

        return attrs

    # Поля, которые реально описывают "ту же строку финансирования" (принадлежность
    # позиции плана + год + источник бюджета). cost и прочие "сырые" атрибуты из API
    # НЕ входят в идентичность — это именно то, что может измениться при пересмотре
    # бюджета на портале и должно ОБНОВИТЬ существующую запись, а не породить новую.
    _MUTABLE_FIELDS = (
        'purchases_items_id', 'cost', 'department_code',
        'program_code', 'budget_code_name', 'unk', 'tk_id',
        'program_class',
    )

    # Поля "ручной" классификации ГКСЭ (см. import_reestr26.py) — портал о них не знает,
    # при версионировании их нужно перенести со старого снимка на новый, иначе каждая
    # смена cost на портале обнуляла бы уже проставленный код ЭКР.
    _MANUAL_CLASSIFICATION_FIELDS = (
        'internal_economic_class', 'internal_economic_section',
        'internal_economic_subsection', 'internal_economic_kind', 'internal_economic_article',
    )

    def create(self, validated_data):
        """Версионирование по образцу PlanItem/PlanItemDetail (см. CurrentStatus.md, решение
        от 2026-10-28): сопоставление по СТАБИЛЬНОМУ ключу (позиция плана + год + источник
        бюджета budget_code + статья ЭКР economic_code). Если значения совпали — это просто
        повтор синхронизации, запись не трогаем. Если разошлись — старый снимок уходит в
        ARCHIVE (неизменным, как есть — это и есть история), создаётся НОВЫЙ снимок со
        статусом ACTIVE.

        Было (баг, найден 2026-10-27, исправлен черновым патчем в тот же день, затем
        переделан на версионирование 2026-10-28): в критерий поиска "уже существующей"
        записи входил и `cost` — из-за этого при пересмотре суммы на портале между
        синхронизациями (напр. 1100000 -> 1400000 для 2026-102377498-62) старая запись
        никогда не находилась, создавалась новая, а старая зависала сиротой (252 случая
        по плану 2026 года, подчищены разовой командой dedupe_budget_costs — к сожалению,
        удалением, а не архивацией, см. CurrentStatus.md). Первая версия фикса просто
        перезаписывала cost поверх старой записи — тоже неверно: уничтожала историю.

        Второй баг того же рода (найден 2026-10-29, при разборе q_fin.txt/answer_fin.txt):
        ключ `(plan_item, year, budget_code)` без `economic_code` был ещё слишком грубым —
        одна позиция плана может законно иметь НЕСКОЛЬКО строк бюджета на один год (многолетняя
        закупка с разбивкой по годам — это `year`, но ТАКЖЕ оплата по разным статьям ЭКР за
        разные части одной закупки в ОДНОМ году — см. API `budget_costs: [...]`, список, а не
        одна запись). При синхронизации список обрабатывается `many=True` последовательно —
        вторая строка с ДРУГИМ `economic_code` того же (plan_item, year, budget_code) находила
        первую как "предыдущую версию той же строки" и архивировала её, хотя это отдельная,
        одновременно действующая строка бюджета. Подтверждено на реальных данных (2026-102377498-15/
        -67/-144 и ещё 13 аналогичных случаев по всей БД, см. CurrentStatus.md, Проход 10) —
        исправлено добавлением `economic_code` в ключ идентичности; восстановление уже
        испорченных записей — отдельной командой `reactivate_split_budget_costs`.

        Третий баг того же рода (найден пользователем 2026-11-17 на `2026-102377498-1351`,
        «Серверное оборудование»): ОДНА и та же `economic_code` ("2 40 01 00") может
        законно относиться к ДВУМ РАЗНЫМ бюджетным параграфам — `functional_code`
        различался ("03 12 00 039" vs "03 12 00 751", строки реестра 1508/1509) при
        полностью совпадающих `plan_item`/`year`/`budget_code`/`economic_code`. Строка с
        параграфом 751 (426 666,67 BYN) ошибочно архивировалась как "предыдущая версия"
        строки с параграфом 039 (853 333,33 BYN), хотя обе — отдельные, одновременно
        действующие строки бюджета (как и в случае с `economic_code` выше). Исправлено тем
        же способом — `functional_code` добавлен в ключ идентичности (и убран из
        `_MUTABLE_FIELDS`, как ранее `economic_code`); восстановление уже испорченных
        записей — той же командой `reactivate_split_budget_costs` (обобщена на оба случая).
        """
        plan_item = validated_data.get('plan_item')

        existing_bc_qs = BudgetCosts.objects.filter(
            plan_item=plan_item,
            year=validated_data.get('year'),
            budget_code=validated_data.get('budget_code'),
            economic_code=validated_data.get('economic_code'),
            functional_code=validated_data.get('functional_code'),
        )

        target_record = existing_bc_qs.filter(status=PlanItemStatus.ACTIVE).first()

        if target_record:
            changed = any(
                field in validated_data and getattr(target_record, field) != validated_data[field]
                for field in self._MUTABLE_FIELDS
            )
            # Сценарий А: полный повтор синхронизации — ничего не изменилось, запись не трогаем.
            if not changed:
                return target_record

            # Сценарий А2: значения разошлись — версионируем: старый снимок в архив (как есть,
            # это и есть история), новый снимок — ACTIVE, с переносом ручной классификации ЭКР.
            with transaction.atomic():
                target_record.status = PlanItemStatus.ARCHIVE
                target_record.save(update_fields=['status', 'changed_at'])

                new_data = dict(validated_data)
                new_data['status'] = PlanItemStatus.ACTIVE
                for field in self._MANUAL_CLASSIFICATION_FIELDS:
                    new_data.setdefault(field, getattr(target_record, field))
                new_record = BudgetCosts.objects.create(**new_data)

            return new_record

        # Сценарий Б: идентичный черновик/пакет ротируется в ACTIVE
        target_record = existing_bc_qs.filter(status=PlanItemStatus.UPLOAD).first()
        if target_record:
            with transaction.atomic():
                BudgetCosts.objects.filter(
                    plan_item=plan_item,
                    status=PlanItemStatus.ACTIVE
                ).update(status=PlanItemStatus.ARCHIVE)

                for field in self._MUTABLE_FIELDS:
                    if field in validated_data:
                        setattr(target_record, field, validated_data[field])
                target_record.status = PlanItemStatus.ACTIVE
                target_record.save()

            return target_record

        # Сценарий В: запись найдена в промежуточных черновиках — уводим в архив
        target_record = existing_bc_qs.exclude(
            status__in=[PlanItemStatus.ACTIVE, PlanItemStatus.UPLOAD]
        ).first()
        if target_record and target_record.status in [
            PlanItemStatus.DRAFT, PlanItemStatus.DRAFT_ON_REVIEW,
            PlanItemStatus.DRAFT_APPROVED, PlanItemStatus.DRAFT_REJECTED,
        ]:
            target_record.delete()

        if 'status' not in validated_data:
            validated_data['status'] = PlanItemStatus.ACTIVE

        return super().create(validated_data)



# =====================================================================
# 2. СЕРИАЛИЗАТОР ОТОБРАЖЕНИЯ (для вывода на фронтенде)
# =====================================================================
class CostDetailResponseSchema(serializers.Serializer):
    total_cost = serializers.DecimalField(max_digits=15, decimal_places=2)
    budget_cost = serializers.DecimalField(max_digits=15, decimal_places=2)
    fund_cost = serializers.DecimalField(max_digits=15, decimal_places=2)
    inner_cost = serializers.DecimalField(max_digits=15, decimal_places=2)

class BudgetCostsForItemSerializer(serializers.ModelSerializer):
    cost_detail = serializers.SerializerMethodField()
    functional_class_detail = FunctionalCodeSerializer(source='functional_class', read_only=True)
    economic_class_detail = ExternalEconomicCodeSerializer(source='economic_class', read_only=True)
    internal_economic_class_detail = InternalEconomicClassifierSerializer(source='internal_economic_class', read_only=True)
    program_class_detail = ProgramCodeSerializer(source='program_class', read_only=True)
    cost_departments = serializers.SerializerMethodField()


    class Meta:
        model = BudgetCosts
        fields = ['id', 'status', 'year', 'cost_detail', 'functional_class_detail', 'economic_class_detail',
                  'internal_economic_class_detail',
                  'program_class_detail', 'department_code', 'unk', 'tk_id', 'budget_code', 'budget_code_name',
                  'cost_departments',

                  ]

    @extend_schema_field(CostDetailResponseSchema)
    def get_cost_detail(self, obj):
        fund_cost, inner_cost = Decimal('0.00'), Decimal('0.00')

        # 2026-11-06 (см. CurrentStatus.md Этап 4.6): все строки бюджета одной позиции
        # относятся к одной и той же активной детали — родительский PlanItemFullSerializer
        # передаёт её через context одним запросом на всю позицию, а не на каждую строку.
        detail = self.context.get('plan_item_detail', serializers.empty)
        if detail is serializers.empty:
            detail = obj.plan_item.details.filter(status=PlanItemStatus.ACTIVE).first() if obj.plan_item else None

        if detail:
            fund_cost = detail.fund_cost
            inner_cost = detail.inner_cost

        budget_cost = Decimal(str(obj.cost)) if obj.cost else Decimal('0.00')
        total_cost = budget_cost + fund_cost + inner_cost

        return {
            "total_cost": total_cost,
            "budget_cost": budget_cost,
            "fund_cost": fund_cost,
            "inner_cost": inner_cost
        }

    def get_cost_departments(self, obj):
        statuses = [PlanItemStatus.ACTIVE]
        if self.context.get('show_archived_funding'):
            statuses.append(PlanItemStatus.ARCHIVE)
        plan_shares = obj.plan_shares.filter(status__in=statuses)
        return PlanShareForBudgetCustSerializer(plan_shares, many=True, context=self.context).data


class BudgetCostsForShortItemSerializer(serializers.ModelSerializer):
    full_cost = serializers.SerializerMethodField()
    internal_economic_class_detail = InternalEconomicClassifierSerializer(source='internal_economic_class', read_only=True)
    # 2026-11-26: баг, найденный пользователем на позициях вида "2026-INTERNAL-00001"
    # (строки реестра, созданные через import_reestr26.py::create_budget_cost_for_item(),
    # а не через синхронизацию с goszakupki.by) — реестр закупок показывал прочерк в
    # колонках "Функциональный код"/"Экономический код", хотя на карточке позиции
    # (plan-items/<id>, BudgetCostsForItemSerializer) эти же данные отображались верно.
    # Причина: `functional_code`/`economic_code` на модели — ДЕНОРМАЛИЗОВАННЫЕ строки
    # "как пришло с API" (нужны BudgetCostsImportSerializer.create() как часть ключа
    # идентичности при версионировании синхронизации) — заполняются ТОЛЬКО через
    # BudgetCostsImportSerializer. Пути создания BudgetCosts НЕ с портала (внутренний
    # реестр, ручная классификация и т.п.) заполняют канонические FK `functional_class`/
    # `economic_class`, но не знают про строковые поля и оставляют их NULL. Раньше этот
    # сериализатор показывал ровно строковые поля — для таких строк выходил None. Теперь
    # FK (`code_api`) — источник истины для отображения, строка — просто фоллбэк на
    # случай (гипотетический) записи со строкой, но без связанного FK-объекта.
    functional_code = serializers.SerializerMethodField()
    economic_code = serializers.SerializerMethodField()

    class Meta:
        model = BudgetCosts
        fields = ['id', 'year', 'full_cost', 'functional_code', 'economic_code', 'internal_economic_class_detail']

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_functional_code(self, obj):
        return (obj.functional_class.code_api if obj.functional_class_id else None) or obj.functional_code

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_economic_code(self, obj):
        return (obj.economic_class.code_api if obj.economic_class_id else None) or obj.economic_code

    @extend_schema_field(serializers.DecimalField(max_digits=15, decimal_places=2))
    def get_full_cost(self, obj):
        # 2026-11-06 (см. CurrentStatus.md Этап 4.6): раньше здесь был главный источник
        # N+1 в `/api/plan_items/` — на КАЖДУЮ строку бюджета переспрашивали БД за
        # `obj.plan_item` (хотя этот PlanItem уже целиком в памяти у родителя) и его
        # `details`. Родительский сериализатор (PlanItemShortSerializer.get_economic_details)
        # передаёт уже известную активную деталь через context одним запросом на позицию.
        detail = self.context.get('plan_item_detail', serializers.empty)
        if detail is serializers.empty:
            detail = obj.plan_item.details.filter(status=PlanItemStatus.ACTIVE).first() if obj.plan_item else None

        portal_cost = (detail.fund_cost + detail.inner_cost) if detail else Decimal('0.00')
        budget_cost = Decimal(str(obj.cost)) if obj.cost else Decimal('0.00')

        return portal_cost + budget_cost

# =====================================================================
# 3. ЧИСТЫЙ СЕРИАЛИЗАТОР
# =====================================================================
class BudgetCostsSerializer(serializers.ModelSerializer):
    # Поиск/отображение по номеру позиции плана, а не только по ID (запрошено фронтом —
    # форма перераспределения лимита иначе не может показать человекочитаемый выбор).
    plan_item_num = serializers.CharField(source='plan_item.num', read_only=True, default=None)

    functional_class_detail = FunctionalCodeSerializer(source='functional_class', read_only=True)
    functional_class_code_api = serializers.CharField(source='functional_class.code_api', read_only=True)

    economic_class_detail = ExternalEconomicCodeSerializer(source='economic_class', read_only=True)
    economic_class_code_api = serializers.CharField(source='economic_class.code_api', read_only=True)

    program_class_detail = ProgramCodeSerializer(source='program_class', read_only=True)
    program_class_code_api = serializers.CharField(source='program_class.code_api', read_only=True)

    internal_economic_class_detail = InternalEconomicClassifierSerializer(source='internal_economic_class', read_only=True)
    internal_economic_class_code = serializers.CharField(source='internal_economic_class.code', read_only=True)

    internal_economic_section_detail = InternalEconomicClassifierSerializer(source='internal_economic_section', read_only=True)
    internal_economic_section_code = serializers.CharField(source='internal_economic_section.code', read_only=True)

    internal_economic_subsection_detail = InternalEconomicClassifierSerializer(source='internal_economic_subsection', read_only=True)
    internal_economic_subsection_code = serializers.CharField(source='internal_economic_subsection.code', read_only=True)

    internal_economic_kind_detail = InternalEconomicClassifierSerializer(source='internal_economic_kind', read_only=True)
    internal_economic_kind_code = serializers.CharField(source='internal_economic_kind.code', read_only=True)

    internal_economic_article_detail = InternalEconomicClassifierSerializer(source='internal_economic_article', read_only=True)
    internal_economic_article_code = serializers.CharField(source='internal_economic_article.code', read_only=True)

    aggregated_cost = serializers.SerializerMethodField()

    class Meta:
        model = BudgetCosts
        fields = ['id', 'plan_item', 'plan_item_num', 'status', 'change_request', 'purchases_items_id', 'aggregated_cost', 'cost',
                  # FUNCTIONAL_CODE:
                  'functional_class', 'functional_class_code_api', 'functional_class_detail',
                  'department_code',
                  # ECONOMIC_CODE:
                  'economic_class', 'economic_class_code_api', 'economic_class_detail',
                  # PROGRAM_CODE:
                  'program_class', 'program_class_code_api', 'program_class_detail',
                  'budget_code', 'budget_code_name',
                  'unk', 'tk_id', 'year',

                  'internal_economic_class', 'internal_economic_class_code', 'internal_economic_class_detail',
                  'internal_economic_section', 'internal_economic_section_code', 'internal_economic_section_detail',
                  'internal_economic_subsection', 'internal_economic_subsection_code',
                  'internal_economic_subsection_detail',
                  'internal_economic_kind', 'internal_economic_kind_code', 'internal_economic_kind_detail',
                  'internal_economic_article', 'internal_economic_article_code', 'internal_economic_article_detail',
                  ]

    @extend_schema_field(serializers.DecimalField(max_digits=15, decimal_places=2))
    def get_aggregated_cost(self, obj):
        if obj.plan_item:
            detail = obj.plan_item.details.filter(status=PlanItemStatus.ACTIVE).first()
            portal_cost = (detail.fund_cost + detail.inner_cost) if detail else Decimal('0.00')
        else:
            portal_cost = Decimal('0.00')

        budget_cost = Decimal(str(obj.cost)) if obj.cost else Decimal('0.00')

        return portal_cost + budget_cost


    def update(self, instance, validated_data):
        # Тот же баг и тот же фикс, что в PlanItemDetailSerializer.update() (см. его docstring/
        # комментарий, CurrentStatus.md, Этап 7, 2026-11-16) — копипаста ошибки между двумя
        # сериализаторами. Воспроизведено здесь же живым curl при проверке фикса
        # PlanItemDetail: PATCH {"internal_economic_class": <то же значение>} на ACTIVE-запись
        # BudgetCosts.id=2915 (без единого упоминания status) тихо откатывал её в DRAFT — ломало
        # то самое прямое редактирование поля `internal_economic_class`, которое роль FINANCIER
        # должна делать без ChangeRequest (см. core/choices.py).
        requested_status = validated_data.get('status')
        if (
            requested_status == PlanItemStatus.ACTIVE
            and instance.status != PlanItemStatus.ACTIVE
        ):
            raise serializers.ValidationError({
                'status': 'Активировать запись напрямую нельзя — используйте одобрение заявки на изменение '
                          '(ChangeRequest.approve), иначе у позиции может оказаться две ACTIVE-записи одновременно.'
            })

        return super().update(instance, validated_data)
