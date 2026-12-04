from rest_framework import serializers
from core.choices import PlanItemStatus
from ..models import Contract, ContractItem
from procurement.serializers.procurementMethodDetail import ProcurementMethodDetailSerializer
from procurement.serializers.supplier import SupplierSerializer
from procurement.serializers.treasuryPayment import TreasuryPaymentSerializer
from procurement.serializers.department import DepartmentSerializer
from procurement.serializers.externalEconomicCode import ExternalEconomicCodeSerializer
from procurement.serializers.functionalCode import FunctionalCodeSerializer
from procurement.serializers.internalEconomicClassifier import InternalEconomicClassifierSerializer


class ContractItemSerializer(serializers.ModelSerializer):
    """Спецификация договора (Детализация списания лимитов подразделений)"""
    # Запрос фронтенда (2026-11-18): подразделение и коды ЭКР — чтобы показывать их в общем
    # реестре /contracts без доп. запросов на клиенте (та же техника, что и
    # TreasuryPaymentSerializer.departments_detail — вложенный сериализатор поверх уже
    # имеющейся связи). В отличие от TreasuryPayment.departments — здесь это не отдельное
    # поле, а резолв через plan_share (department всегда есть, коды ЭКР могут быть не
    # проставлены — nullable FK на BudgetCosts, тогда вернётся null).
    department_detail = DepartmentSerializer(source='plan_share.department', read_only=True)
    economic_class_detail = ExternalEconomicCodeSerializer(source='plan_share.budget_cost.economic_class', read_only=True)
    # Добавлено (2026-11-27): symметрично economic_class_detail — без него фронтенд не может
    # определить, к какому параграфу (functional_class) относится строка спецификации, и не
    # может корректно пересчитать сумму под фильтром "Договоры" по параграфу (см. то же, уже
    # решённое, по статье ЭКР ниже — ContractFilter.functional_class в views/contract.py уже
    # фильтрует по этому пути, но до этой правки сериализатор не отдавал сам код/описание).
    functional_class_detail = FunctionalCodeSerializer(source='plan_share.budget_cost.functional_class', read_only=True)
    internal_economic_class_detail = InternalEconomicClassifierSerializer(
        source='plan_share.budget_cost.internal_economic_class', read_only=True,
    )
    # Добавлено (2026-11-27): без этого фронтенд не может отличить строку, чья классификация
    # (PlanShare/BudgetCosts) ещё ACTIVE, от строки, чья BudgetCosts уже заменена новой версией
    # (ARCHIVE — при перераспределении/калибровке лимитов, сам ContractItem при этом не меняется
    # и продолжает указывать на старую запись). Реальный кейс на проде: договор "10-26/ОБ1198" —
    # 24 ACTIVE строки + 1 ARCHIVE (см. CurrentStatus.md, разбор статьи 1.10.10.99) — фронтовая
    # сумма "Договоров" при фильтре по статье считала ARCHIVE-строку наравне с ACTIVE, хотя
    # general_money_report.py (и сам ContractFilter — см. combined_relation_extra_kwargs в
    # views/contract.py) её не учитывает. Один булев флаг вместо двух строк status — фронту
    # нужно только "учитывать эту строку в сумме или нет", а не сами значения статусов.
    is_active_budget_line = serializers.SerializerMethodField()

    class Meta:
        model = ContractItem
        fields = [
            'id', 'contract', 'title', 'year', 'plan_share', 'contract_amount', 'contract_cost',
            'department_detail', 'economic_class_detail', 'functional_class_detail',
            'internal_economic_class_detail', 'is_active_budget_line',
        ]

    def get_is_active_budget_line(self, obj) -> bool:
        return (
            obj.plan_share.status == PlanItemStatus.ACTIVE
            and obj.plan_share.budget_cost.status == PlanItemStatus.ACTIVE
        )


class ContractSerializer(serializers.ModelSerializer):
    """Единый зарегистрированный договор ГКСЭ (Шапка + Аналитика)"""
    # Вложенное отображение объектов для удобства фронтенда в двухпанельном интерфейсе
    supplier_detail = SupplierSerializer(source='supplier', read_only=True)
    procurement_method_detail_info = ProcurementMethodDetailSerializer(source='procurement_method_detail',
                                                                       read_only=True)

    # Спецификация и платежки подтягиваются автоматически через related_name
    # (у TreasuryPayment.contract related_name='treasury_payments', а не 'payments' —
    # поэтому source указан явно)
    items = ContractItemSerializer(many=True, read_only=True)
    payments = TreasuryPaymentSerializer(source='treasury_payments', many=True, read_only=True)

    # ⚠️ КРИТИЧНО ДЛЯ АВТОТИПИЗАЦИИ: Явно указываем drf-spectacular типы динамических свойств @property
    days_remaining = serializers.IntegerField(read_only=True)
    is_urgent_warning = serializers.BooleanField(read_only=True)

    # Реальные (не прогнозные) план/факт по кварталам — см. Contract.get_quarterly_finance()
    quarterly_finance = serializers.SerializerMethodField()

    class Meta:
        model = Contract
        fields = [
            'id', 'number', 'contract_date', 'supplier', 'supplier_detail',
            'total_cost', 'buyer', 'parent_contract', 'plan_item', 'received_date',
            'is_registered_in_treasury', 'payment_terms', 'planned_delivery_date',
            'notice', 'fixed_assets_plan_item', 'procurement_method_detail',
            'procurement_method_detail_info', 'construction_type', 'created_at',
            'items', 'payments', 'days_remaining', 'is_urgent_warning', 'quarterly_finance'
        ]

    def validate_parent_contract(self, parent):
        if parent is not None and self.instance is not None and parent.pk == self.instance.pk:
            raise serializers.ValidationError(
                "Дополнительное соглашение не может ссылаться на себя.",
            )
        return parent

    def get_quarterly_finance(self, obj) -> list:
        return obj.get_quarterly_finance()
