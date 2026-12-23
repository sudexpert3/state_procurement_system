"""Полномочия ролей. Доступ к отдельным объектам определяется в procurement.access."""
from rest_framework.permissions import BasePermission

from core.choices import UserRoleType

CAPABILITIES = {
    'manage_users': {UserRoleType.ADMIN_MAIN},
    'edit_contracts': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    # Решение пользователя (2026-11-20): корректировка общих лимитов из файла fin_YYYY.xlsb
    # (страница "Общие деньги") — только главный администратор и финансист (см.
    # UserRoleType.FINANCIER — "осуществляет корректировку лимитов: или из файла или руками").
    # Без отдельного согласования — см. services/change_requests.py::create_budget_limit_correction().
    'budget_limit_correction': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    # Решение пользователя (2026-11-23): распределение лимитов по держателям (подразделениям)
    # правится напрямую, без согласования — т.к. и так доступно только финансисту/админу
    # (см. UserRoleType.FINANCIER — "осуществляет корректировку лимитов... руками").
    'department_limits': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    'plan_item_history_manage': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    'edit_plan_data': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    'review_plan_requests': {UserRoleType.ADMIN_MAIN, UserRoleType.FINANCIER},
    'send_plan_to_portal': {UserRoleType.ADMIN_MAIN, UserRoleType.MAIN_PURCHASER},
}


def role_has_capability(role, capability):
    return role in CAPABILITIES.get(capability, set())


def has_capability(capability):
    """Фабрика DRF permission-класса: `permission_classes = [has_capability('manage_users')]`.
    Суперпользователь (createsuperuser/`/admin/`) — всегда True, независимо от role, т.к.
    is_superuser исторически уже означает полный доступ в Django."""

    class _HasCapability(BasePermission):
        def has_permission(self, request, view):
            user = request.user
            if not user or not user.is_authenticated:
                return False
            if user.is_superuser:
                return True
            profile = getattr(user, 'profile', None)
            return bool(profile) and role_has_capability(profile.role, capability)

    _HasCapability.__name__ = f"HasCapability_{capability}"
    return _HasCapability
