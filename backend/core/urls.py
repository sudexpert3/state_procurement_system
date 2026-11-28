"""
URL configuration for core project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/5.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from django.conf import settings
from procurement.views import (PurchasesViewSet,
                               PlanItemViewSet, UnitOfMeasurementViewSet, OkrbProductViewSet,
                               BudgetCostsViewSet, FunctionalCodeViewSet, ExternalEconomicCodeViewSet,
                               InternalEconomicClassifierViewSet, ProgramCodeViewSet,
                               ContractViewSet, SupplierViewSet, BuyerViewSet, ProcurementMethodDetailViewSet,
                               TreasuryPaymentViewSet, ContractQuarterlyFinanceViewSet,
                               DepartmentViewSet,
                               GosZakupkiPushPlanItemsAPIView, GosZakupkiDeletePlanItemsAPIView, PlanItemDetailViewSet,
                               ChangeRequestViewSet, BudgetExecutionReportAPIView,
                               DepartmentArticleLimitViewSet, GeneralMoneyReportAPIView, PlanShareViewSet,
                               KindOfPaymentViewSet, BudgetQuarterlyLimitViewSet, CustomCategoryViewSet,
                               PlanItemHistoryEventViewSet, PlanItemHistoryEventTypeViewSet,
                               )
from procurement.views import (get_purchases_view, get_purchases_items, get_data_gpz)
from authentication.views import UserViewSet, MeAPIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

router = DefaultRouter()
router.register(r'purchases', PurchasesViewSet, basename='purchases')
router.register(r'plan_items', PlanItemViewSet, basename='plan_items')
router.register(r'plan_items_details', PlanItemDetailViewSet, basename='plan_items_details')
router.register(r'units_of_measurement', UnitOfMeasurementViewSet, basename='unit_of_measurement')
router.register(r'okrb', OkrbProductViewSet, basename='okrb')
router.register(r'budget_costs', BudgetCostsViewSet, basename='budget_costs')
router.register(r'plan_shares', PlanShareViewSet, basename='plan_shares')
router.register(r'functional_code', FunctionalCodeViewSet, basename='functional_code')
router.register(r'economic_code', ExternalEconomicCodeViewSet, basename='economic_code')
router.register(r'internal_economic_code', InternalEconomicClassifierViewSet, basename='internal_economic_classifier')
router.register(r'program_code', ProgramCodeViewSet, basename='program_code')
router.register(r'contracts', ContractViewSet, basename='contracts')
router.register(r'suppliers', SupplierViewSet, basename='suppliers')
router.register(r'buyers', BuyerViewSet, basename='buyers')
router.register(r'procurement_methods', ProcurementMethodDetailViewSet, basename='procurement_methods')
router.register(r'payments', TreasuryPaymentViewSet, basename='payments')
router.register(r'kind_of_payment', KindOfPaymentViewSet, basename='kind_of_payment')
router.register(r'contract_quarterly_finance', ContractQuarterlyFinanceViewSet, basename='contract_quarterly_finance')
router.register(r'departments', DepartmentViewSet, basename='departments')
router.register(r'change_requests', ChangeRequestViewSet, basename='change_requests')
router.register(r'department_article_limits', DepartmentArticleLimitViewSet, basename='department_article_limits')
router.register(r'custom_categories', CustomCategoryViewSet, basename='custom_categories')
router.register(r'plan_item_history_events', PlanItemHistoryEventViewSet, basename='plan_item_history_events')
router.register(
    r'plan_item_history_event_types', PlanItemHistoryEventTypeViewSet, basename='plan_item_history_event_types',
)
router.register(r'budget_quarterly_limit', BudgetQuarterlyLimitViewSet, basename='budget_quarterly_limit')
router.register(r'users', UserViewSet, basename='users')


# router.register(r'api_purchases', PurchasesViewSet, basename='api_purchases')

urlpatterns = [
    path('admin/', admin.site.urls),

    # Аутентификация (Этап 7, 2026-11-14) — simplejwt, без Djoser (см. core/settings.py).
    path('api/auth/token/', TokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/auth/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('api/auth/me/', MeAPIView.as_view(), name='auth-me'),

    # Скачивание схемы в формате YAML (из неё будем делать типы)
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    # Интерактивная документация Swagger для обсуждения с фронтендером
    path('api/schema/swagger-ui/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),

    path('api/gosakupki/get_purchases_all', get_purchases_view, name='get_purchases_all'),
    path('api/gosakupki/get_purchases_items/<int:purchase_id>/', get_purchases_items, name='get_purchases_items'),
    path('api/gosakupki/get_gpz/<int:purchase_id>/', get_data_gpz, name='get_data_gpz'),

    path('api/reports/budget_execution/', BudgetExecutionReportAPIView.as_view(), name='budget-execution-report'),
    path('api/reports/general_money/', GeneralMoneyReportAPIView.as_view(), name='general-money-report'),

    path('api/goszakupki/push-plan-items/', GosZakupkiPushPlanItemsAPIView.as_view(), name='gz-push-plan-items'),
    path('api/goszakupki/delete-plan-items/', GosZakupkiDeletePlanItemsAPIView.as_view(), name='gz-delete-plan-items'),

    path('api/', include(router.urls)),
]

# Добавляем раздачу медиа-файлов (только для разработки)
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
