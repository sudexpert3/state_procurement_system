from django.db import transaction
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission, SAFE_METHODS

from core.choices import ChangeRequestStatus, PlanItemStatus, UserRoleType
from procurement.models import ChangeRequest, Contract, PlanItem, PlanItemDetail, PlanShare


REFERENCE_ENDPOINTS = {
    'buyers', 'custom_categories', 'departments', 'economic_code',
    'functional_code', 'internal_economic_classifier', 'kind_of_payment',
    'okrb', 'plan_item_history_event_types', 'procurement_methods', 'program_code',
    'purchases', 'suppliers', 'unit_of_measurement',
}
SCOPED_ENDPOINTS = {
    'budget_costs', 'contract_quarterly_finance', 'contracts', 'payments',
    'plan_items', 'plan_items_details', 'plan_shares', 'plan_item_history_events',
}
DEPARTMENT_DRAFT_ENDPOINTS = {'budget_costs', 'plan_items_details', 'plan_shares'}


def restricted_profile(user):
    profile = getattr(user, 'profile', None)
    if not user.is_superuser and profile and profile.role in (
        UserRoleType.PURCHASING_SPECIALIST, UserRoleType.DEPARTMENT_FINANCIER,
    ):
        return profile
    return None


def buyer_positions(profile):
    if not profile.buyer_id:
        return PlanItem.objects.none()
    details = PlanItemDetail.objects.filter(
        status=PlanItemStatus.ACTIVE, buyer_id=profile.buyer_id,
    )
    return PlanItem.objects.filter(pk__in=details.values('plan_item_id'), is_active=True)


def department_shares(department_id):
    return PlanShare.objects.filter(
        department_id=department_id, status=PlanItemStatus.ACTIVE,
        budget_cost__status=PlanItemStatus.ACTIVE,
        budget_cost__plan_item__is_active=True,
    )


def department_positions(department_id):
    return PlanItem.objects.filter(
        pk__in=department_shares(department_id).values('budget_cost__plan_item_id'),
    )


def department_requests(user, profile):
    return ChangeRequest.objects.filter(applicant=user, department_id=profile.department_id)


def related_contracts(positions):
    return Contract.objects.filter(
        Q(plan_item_id__in=positions, items__isnull=True)
        | Q(items__plan_share__budget_cost__plan_item_id__in=positions),
    )


class ProcurementAccess(BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user.is_authenticated:
            return False
        profile = restricted_profile(user)
        if profile is None:
            return user.is_superuser or getattr(user, 'profile', None) is not None

        endpoint = getattr(view, 'basename', None)
        action = getattr(view, 'action', None)
        has_department = (
            profile.role == UserRoleType.DEPARTMENT_FINANCIER and profile.department_id is not None
        )
        if request.method in SAFE_METHODS:
            if endpoint in REFERENCE_ENDPOINTS | SCOPED_ENDPOINTS:
                return True
            return (
                has_department and action in ('list', 'retrieve')
                and endpoint in ('department_article_limits', 'change_requests')
            )

        if endpoint == 'plan_item_history_events':
            return bool(profile.buyer_id) and action in ('create', 'update', 'partial_update')
        if not has_department:
            return False
        if endpoint == 'change_requests':
            return action in ('create', 'submit', 'destroy')
        if endpoint in DEPARTMENT_DRAFT_ENDPOINTS:
            return action in ('update', 'partial_update')
        return (endpoint, action) in {
            ('plan_items', 'create_with_financing'), ('contracts', 'create'),
        }


class ScopedProcurementQueryset:
    def filter_queryset(self, queryset):
        user = self.request.user
        profile = restricted_profile(user)
        if profile is not None:
            queryset = self.scope_queryset(queryset, user, profile)
        return super().filter_queryset(queryset)

    def scope_queryset(self, queryset, user, profile):
        endpoint = self.basename
        department_id = (
            profile.department_id if profile.role == UserRoleType.DEPARTMENT_FINANCIER else None
        )
        if endpoint == 'department_article_limits':
            return queryset.filter(department_id=department_id, status=PlanItemStatus.ACTIVE)

        positions = buyer_positions(profile)
        drafts = ChangeRequest.objects.none()
        if department_id:
            positions = positions | department_positions(department_id)
            drafts = department_requests(user, profile)
        if endpoint == 'change_requests':
            return queryset.filter(pk__in=drafts.values('pk'))
        if endpoint == 'plan_items':
            return queryset.filter(
                Q(pk__in=positions.values('pk')) | Q(pk__in=drafts.values('plan_item_id')),
            )
        if endpoint in ('contracts', 'payments', 'contract_quarterly_finance'):
            contracts = related_contracts(positions.values('pk')).values('pk')
            if endpoint == 'contracts':
                return queryset.filter(pk__in=contracts)
            restriction = Q(contract_id__in=contracts)
            if endpoint == 'payments':
                restriction |= Q(contract__isnull=True, plan_item_id__in=positions.values('pk'))
                if department_id:
                    restriction |= Q(
                        contract__isnull=True, plan_item__isnull=True, departments=department_id,
                    )
                return queryset.filter(restriction).distinct()
            return queryset.filter(restriction)

        position_field = 'budget_cost__plan_item_id' if endpoint == 'plan_shares' else 'plan_item_id'
        restriction = Q(**{f'{position_field}__in': positions.values('pk')})
        if endpoint in DEPARTMENT_DRAFT_ENDPOINTS:
            restriction &= Q(status__in=(PlanItemStatus.ACTIVE, PlanItemStatus.ARCHIVE))
            restriction |= Q(change_request_id__in=drafts.values('pk'))
        return queryset.filter(restriction)


class DepartmentDraftUpdate:
    @transaction.atomic
    def perform_update(self, serializer):
        profile = restricted_profile(self.request.user)
        if profile is not None:
            self.check_department_draft(serializer, profile)
        super().perform_update(serializer)

    def check_department_draft(self, serializer, profile):
        instance = serializer.instance
        request = department_requests(self.request.user, profile).select_for_update().filter(
            pk=instance.change_request_id, status=ChangeRequestStatus.DRAFT,
        ).first()
        if request is None or instance.status != PlanItemStatus.DRAFT:
            raise PermissionDenied('Доступно редактирование собственного черновика.')
        instance.refresh_from_db()

        fixed_fields = {
            'change_request', 'status', 'plan_item', 'budget_cost', 'department',
            'purchases_item_id', 'purchases_items_id', 'purchases_id', 'num',
        }
        data = serializer.validated_data
        if instance.status != PlanItemStatus.DRAFT or any(
            data[field] != getattr(instance, field) for field in fixed_fields & data.keys()
        ):
            raise PermissionDenied('Нельзя изменить принадлежность или статус черновика.')

        shares = PlanShare.objects.filter(change_request=request)
        if self.basename == 'plan_shares':
            allowed = instance.department_id == profile.department_id
        else:
            if self.basename == 'budget_costs':
                shares = shares.filter(budget_cost=instance)
            allowed = (
                shares.filter(department_id=profile.department_id).exists()
                and not shares.exclude(department_id=profile.department_id).exists()
            )
        if not allowed:
            raise PermissionDenied('Доступны изменения финансирования своего подразделения.')
