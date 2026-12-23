from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers

from core.choices import ChangeRequestKind, PlanItemStatus
from procurement.access import restricted_profile
from procurement.models import BudgetCosts, ChangeRequest, PlanItem, PlanItemDetail, PlanShare


class PlanItemNewShareSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlanShare
        fields = (
            'department', 'shared_amount', 'shared_cost', 'shared_fund_cost',
            'shared_inner_cost',
        )
        extra_kwargs = {
            field: {'min_value': 0}
            for field in fields if field != 'department'
        }


class PlanItemNewBudgetSerializer(serializers.ModelSerializer):
    shares = PlanItemNewShareSerializer(many=True, required=False)

    class Meta:
        model = BudgetCosts
        fields = (
            'year', 'cost', 'functional_class', 'economic_class', 'program_class',
            'internal_economic_class', 'department_code', 'unk', 'tk_id',
            'budget_code', 'budget_code_name', 'shares',
        )
        extra_kwargs = {
            'year': {'min_value': 1},
            'cost': {'min_value': 0},
            'tk_id': {'min_value': 0},
            'budget_code': {'min_value': 0},
        }

    def validate(self, attrs):
        shares = attrs.get('shares', [])
        departments = {share['department'].pk for share in shares}
        if len(departments) != len(shares):
            raise serializers.ValidationError({
                'shares': 'Подразделение-держатель уже указано в этой строке финансирования.',
            })
        return attrs


class PlanItemNewDetailSerializer(serializers.ModelSerializer):
    procedure_months = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=12),
        required=False,
        max_length=12,
    )

    class Meta:
        model = PlanItemDetail
        fields = (
            'title', 'okrb_product', 'type', 'val_amount', 'val_unit', 'fund_cost',
            'inner_cost', 'val_currency', 'procedure_months', 'is_by_organizator',
            'buyer', 'beneficiary_departments',
        )
        extra_kwargs = {
            field: {'min_value': 0} for field in ('val_amount', 'fund_cost', 'inner_cost')
        }


class PlanItemCreateSerializer(serializers.ModelSerializer):
    num = serializers.CharField(max_length=32, required=False, allow_blank=True)
    detail = PlanItemNewDetailSerializer(write_only=True)
    financing = PlanItemNewBudgetSerializer(many=True, required=False, write_only=True)

    class Meta:
        model = PlanItem
        fields = ('plan_purchase', 'num', 'is_public', 'detail', 'financing')

    def create(self, validated_data):
        request = self.context.get('request')
        profile = restricted_profile(request.user) if request else None
        detail_data = validated_data.pop('detail')
        financing = validated_data.pop('financing', [])
        if profile is not None and (
            not financing or any(
                not line.get('shares') or any(
                    share['department'].pk != profile.department_id for share in line['shares']
                )
                for line in financing
            )
        ):
            raise serializers.ValidationError({
                'financing': 'В каждой строке укажите своё подразделение как держателя.',
            })
        departments = detail_data.pop('beneficiary_departments', [])
        detail_data['procedure_months'] = sorted(set(detail_data.get('procedure_months', [])))
        product = detail_data.get('okrb_product')
        unit = detail_data.get('val_unit')
        validated_data['num'] = validated_data.get('num') or None

        try:
            with transaction.atomic():
                item = PlanItem.objects.create(is_active=profile is None, **validated_data)
                approval = None
                if profile is not None:
                    approval = ChangeRequest.objects.create(
                        kind=ChangeRequestKind.PLAN_ITEM_CREATION, plan_item=item,
                        department_id=profile.department_id, applicant=request.user,
                    )
                row_status = PlanItemStatus.DRAFT if approval else PlanItemStatus.ACTIVE
                detail = PlanItemDetail.objects.create(
                    plan_item=item,
                    num=item.num or '',
                    status=row_status, change_request=approval,
                    okrb=product.code if product else '',
                    okrb_title=product.title if product else '',
                    val_type=unit.code if unit else '',
                    **detail_data,
                )
                detail.beneficiary_departments.set(departments)
                self._create_financing(item, financing, row_status, approval)
        except IntegrityError:
            if validated_data['num'] and PlanItem.objects.filter(
                num=validated_data['num'],
                is_public=validated_data.get('is_public', True),
            ).exists():
                raise serializers.ValidationError({
                    'num': 'Позиция с таким номером уже существует.',
                }) from None
            raise

        return item

    def _create_financing(self, item, financing, row_status, approval):
        for line_number, line in enumerate(financing, start=1):
            shares = line.pop('shares', [])
            if item.plan_purchase.year:
                line.setdefault('year', item.plan_purchase.year)
            for field in ('functional', 'economic', 'program'):
                classifier = line.get(f'{field}_class')
                if classifier:
                    line[f'{field}_code'] = classifier.code_api
            budget = BudgetCosts.objects.create(
                plan_item=item, status=row_status, change_request=approval,
                purchases_items_id=0, **line,
            )
            for share_number, share in enumerate(shares, start=1):
                try:
                    PlanShare.objects.create(
                        budget_cost=budget, status=row_status, change_request=approval, **share,
                    )
                except DjangoValidationError as error:
                    raise serializers.ValidationError({
                        'financing': [
                            f'Строка {line_number}, держатель {share_number}. {message}'
                            for message in error.messages
                        ],
                    }) from error
