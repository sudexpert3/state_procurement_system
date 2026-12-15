from rest_framework import serializers
from django.db import transaction
from core.choices import PlanItemStatus
from procurement.models import PlanItemDetail, OkrbProduct, UnitOfMeasurement
from procurement.services.plan_item_changes import update_from_api
from .buyer import BuyerSerializer


class PlanItemDetailSerializer(serializers.ModelSerializer):
    buyer_detail = BuyerSerializer(source='buyer', read_only=True)
    class Meta:
        model = PlanItemDetail
        fields = ['id', 'plan_item', 'created_at', 'changed_at', 'status', 'change_request', 'purchases_item_id',
                  'purchases_id', 'unp_budget', 'num', 'title', 'okrb', 'okrb_title', 'okrb_product', 'type',
                  'val_amount', 'val_type', 'val_unit', 'fund_cost', 'inner_cost', 'val_currency', 'procedure_months',
                  'is_by_organizator', 'buyer', 'buyer_detail', 'beneficiary_departments'
                  ]
        extra_kwargs = {
            'created_at': {'required': False},
            'changed_at': {'required': False},
            'status': {'required': False},
            'okrb_product': {'required': False, 'allow_null': True},
            'val_unit': {'required': False, 'allow_null': True},
            'purchases_item_id': {'required': False},
        }

    @transaction.atomic
    def update(self, instance, validated_data):
        request = self.context.get('request')
        if request is not None:
            if 'okrb' in validated_data and validated_data['okrb'] != instance.okrb:
                product = OkrbProduct.objects.filter(code=validated_data['okrb']).first()
                validated_data['okrb_product'] = product
                if product:
                    validated_data['okrb_title'] = product.title
            if 'val_type' in validated_data and validated_data['val_type'] != instance.val_type:
                validated_data['val_unit'] = UnitOfMeasurement.objects.filter(code=validated_data['val_type']).first()
            return update_from_api(
                instance, validated_data, super().update, request,
                {'buyer', 'beneficiary_departments'},
                {'created_at', 'changed_at', 'purchases_item_id', 'purchases_id', 'num'},
            )
        # КРИТИЧНЫЙ БАГ (найден агентом-фронтендом, 2026-11-16): раньше ЛЮБОЙ PATCH —
        # даже не затрагивающий status вовсе (напр. {"buyer": 4}) — принудительно сбрасывал
        # status в DRAFT, потому что `status is None` (поле не передано) тоже попадало в
        # условие "ставим DRAFT". Это ломало прямое редактирование полей ACTIVE-записи
        # (buyer/internal_economic_class — разрешено роли FINANCIER без ChangeRequest, см.
        # core/choices.py), а заодно не давало вручную исправить уже сломанную запись через
        # PATCH {"status": "ACTIVE"} — та же ветка перехватывала и его. Воспроизведено на
        # PlanItemDetail.id=2898, см. CurrentStatus.md.
        #
        # Сохранён единственный осмысленный защитный смысл исходного кода: активация
        # записи напрямую через голый PATCH действительно опасна — она не архивирует старую
        # ACTIVE-версию (в отличие от services/change_requests.py::approve()) и может
        # оставить у позиции плана ДВЕ одновременно ACTIVE записи (DB-уровневого ограничения
        # на это нет — история таких задвоений подробно описана в CurrentStatus.md). Поэтому
        # явный переход В ACTIVE из ЛЮБОГО другого статуса по-прежнему запрещён — но теперь
        # явной ошибкой 400, а не тихой подменой на DRAFT; все остальные случаи (status не
        # передан, либо передан, но совпадает с текущим, либо меняется на любой НЕ-ACTIVE
        # статус) обрабатываются как обычное частичное обновление.
        requested_status = validated_data.get('status')
        if (
            requested_status == PlanItemStatus.ACTIVE
            and instance.status != PlanItemStatus.ACTIVE
        ):
            raise serializers.ValidationError({
                'status': 'Активировать позицию напрямую нельзя — используйте одобрение заявки на изменение '
                          '(ChangeRequest.approve), иначе у позиции может оказаться две ACTIVE-записи одновременно.'
            })

        return super().update(instance, validated_data)


class PlanItemDetailImportSerializer(serializers.ModelSerializer):
    """
    Сериализатор входных данных текстовых спецификаций ГПЗ.
    Автоматически очищает данные и связывает сырые коды с ведомственными справочниками.
    """

    class Meta:
        model = PlanItemDetail
        fields = [
            'plan_item', 'status', 'purchases_item_id', 'purchases_id',
            'unp_budget', 'num', 'title', 'okrb', 'okrb_title', 'okrb_product',
            'type', 'val_amount', 'val_type', 'val_unit', 'fund_cost', 'inner_cost',
            'val_currency', 'procedure_months', 'is_by_organizator'
        ]
        extra_kwargs = {
            'plan_item': {'required': False},  # Передается программно в цикле вьюхи
            'purchases_item_id': {'required': False},  # Передается программно в цикле вьюхи
            'okrb_product': {'required': False, 'allow_null': True},  # Разрешается в validate()
            'val_unit': {'required': False, 'allow_null': True},  # Разрешается в validate()
            'status': {'required': False},  # По умолчанию выставляется программно
        }

    def to_internal_value(self, data):
        """ Очистка сырых данных, полученных от goszakupki.by """
        if not isinstance(data, dict):
            return super().to_internal_value(data)

        raw_data = data.copy()
        raw_data.pop('id', None)

        for field in ['num', 'unp_budget', 'title', 'okrb', 'okrb_title', 'type', 'val_type', 'val_currency']:
            if field in raw_data and raw_data[field] is not None:
                raw_data[field] = str(raw_data[field]).strip() or None

        # Страхуем входящие числовые поля, если API прислало их в виде текста
        for decimal_field in ['val_amount', 'fund_cost', 'inner_cost']:
            if decimal_field not in raw_data or raw_data[decimal_field] is None or str(raw_data[decimal_field]).strip() == "":
                raw_data[decimal_field] = '0.00'
            elif isinstance(raw_data[decimal_field], str):
                # Если пришла строка, убираем пробелы и правим белорусскую запятую на точку
                raw_data[decimal_field] = raw_data[decimal_field].replace(',', '.').strip()
                if raw_data[decimal_field] == "":
                    raw_data[decimal_field] = '0.00'

        if 'is_by_organizator' in raw_data:
            is_by_org = raw_data['is_by_organizator']
            if isinstance(is_by_org, str):
                raw_data['is_by_organizator'] = is_by_org.lower().strip() == 'true'
            else:
                raw_data['is_by_organizator'] = bool(is_by_org)

        return super().to_internal_value(raw_data)

    def validate(self, attrs):
        """ Автоматическое связывание со справочниками.
           Превращает сырые коды Минфина в полноценные объекты СУБД PostgreSQL.
        """
        okrb_code = attrs.get('okrb', None)
        okrb_title = attrs.get('okrb_title', '')
        if okrb_code:
            okrb_obj, _ = OkrbProduct.objects.get_or_create(
                code=okrb_code,
                defaults={"title": f"НОВЫЙ: {okrb_title}", "is_active": True}
            )
            attrs["okrb_product"] = okrb_obj

        val_type_code = attrs.get('val_type', None)
        if val_type_code:
            val_unit_obj, _ = UnitOfMeasurement.objects.get_or_create(
                code=val_type_code,
                defaults={"short_name": f"НОВЫЙ: {val_type_code}", "is_active": True}
            )
            attrs["val_unit"] = val_unit_obj

        # Принудительно форматируем список месяцев, если он пришел в виде строки, а не JSON-массива
        procedure_months = attrs.get('procedure_months')
        if isinstance(procedure_months, str):
            import json
            try:
                attrs['procedure_months'] = json.loads(procedure_months)
            except (ValueError, TypeError):
                attrs['procedure_months'] = []

        return attrs
