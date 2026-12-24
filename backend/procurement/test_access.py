from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from core.choices import ChangeRequestKind, ChangeRequestStatus, PlanItemStatus, UserRoleType
from procurement.models import (
    BudgetCosts, Buyer, ChangeRequest, Contract, ContractItem, Department,
    DepartmentArticleLimit, ExternalEconomicCode, FunctionalCode,
    InternalEconomicClassifier, KindOfPayment, PlanItem, PlanItemDetail,
    PlanItemHistoryEvent, PlanItemHistoryEventType, PlanShare, Purchases, Supplier,
    TreasuryPayment,
)


class ProcurementAccessTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.buyer = Buyer.objects.create(shot_name='Исполнитель А', full_name='Исполнитель закупок А')
        cls.department = Department.objects.create(short_name='А', full_name='Подразделение А')
        cls.other_department = Department.objects.create(short_name='Б', full_name='Подразделение Б')
        cls.purchaser = users.create_user(username='purchaser')
        cls.purchaser.profile.buyer = cls.buyer
        cls.purchaser.profile.save()
        cls.department_financier = users.create_user(username='department')
        profile = cls.department_financier.profile
        profile.role = UserRoleType.DEPARTMENT_FINANCIER
        profile.department = cls.department
        profile.save()
        cls.central_financier = users.create_user(username='central')
        cls.central_financier.profile.role = UserRoleType.FINANCIER
        cls.central_financier.profile.save()
        cls.purchase = Purchases.objects.create(year=2027)
        cls.own_item, cls.own_share = cls.make_position(cls.department, cls.buyer)
        cls.other_item, cls.other_share = cls.make_position(cls.other_department)
        cls.other_item.details.get().beneficiary_departments.add(cls.department)
        cls.supplier = Supplier.objects.create(name='Поставщик')

    @classmethod
    def make_position(cls, department, buyer=None):
        item = PlanItem.objects.create(plan_purchase=cls.purchase, is_public=False)
        PlanItemDetail.objects.create(
            plan_item=item, title='Позиция', buyer=buyer, status=PlanItemStatus.ACTIVE,
        )
        budget = BudgetCosts.objects.create(
            plan_item=item, year=2027, cost=100, purchases_items_id=0, status=PlanItemStatus.ACTIVE,
        )
        share = PlanShare.objects.create(budget_cost=budget, department=department, shared_cost=100)
        return item, share

    @staticmethod
    def client_as(user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def test_supplier_default_activity_and_directory_access(self):
        body = {'name': 'Новый поставщик', 'unp': '987654321'}
        scoped_client = self.client_as(self.department_financier)
        self.assertEqual(scoped_client.post('/api/suppliers/', body).status_code, 403)

        client = self.client_as(self.central_financier)
        created = client.post('/api/suppliers/', body, format='json')
        self.assertEqual(created.status_code, 201)
        self.assertIs(created.data['is_active'], True)
        self.assertEqual(client.post('/api/suppliers/', body, format='json').status_code, 400)

        url = f"/api/suppliers/{created.data['id']}/"
        updated = client.patch(url, {'is_active': False}, format='json')
        self.assertEqual(updated.status_code, 200)
        self.assertIs(scoped_client.get(url).data['is_active'], False)

    def test_purchaser_reads_only_assigned_positions_and_related_financing(self):
        self.assertEqual(APIClient().get('/api/plan_items/').status_code, 401)
        client = self.client_as(self.purchaser)
        response = client.get('/api/plan_items/', {'purchase': self.purchase.pk})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row['id'] for row in response.data['results']], [self.own_item.pk])
        self.assertEqual(client.get(f'/api/plan_items/{self.other_item.pk}/').status_code, 404)
        self.assertEqual(client.get(f'/api/plan_shares/{self.other_share.pk}/').status_code, 404)
        self.assertEqual(client.get('/api/reports/general_money/').status_code, 403)
        self.assertEqual(client.get('/api/department_article_limits/').status_code, 403)
        self.assertEqual(client.get('/api/buyers/').status_code, 200)
        self.assertEqual(client.post('/api/buyers/', {}, format='json').status_code, 403)

    def test_shared_contract_and_its_payments_are_visible_in_full(self):
        shared = Contract.objects.create(
            number='Общий', total_cost=200, supplier=self.supplier, planned_delivery_date=date(2027, 12, 31),
        )
        for share in (self.own_share, self.other_share):
            ContractItem.objects.create(
                contract=shared, plan_share=share, year=2027, contract_amount=1, contract_cost=100,
            )
        hidden = Contract.objects.create(
            number='Чужой', total_cost=100, supplier=self.supplier, plan_item=self.other_item,
            planned_delivery_date=date(2027, 12, 31),
        )
        kind = KindOfPayment.objects.create(name='Тест')
        shared_payment = TreasuryPayment.objects.create(
            contract=shared, kind=kind, amount=50, payment_year=2027, payment_date=date(2027, 1, 1),
            program_class=None,
        )
        direct_payment = TreasuryPayment.objects.create(
            plan_item=self.own_item, kind=kind, amount=10, payment_year=2027, payment_date=date(2027, 1, 1),
            program_class=None,
        )
        TreasuryPayment.objects.create(
            contract=hidden, kind=kind, amount=20, payment_year=2027, payment_date=date(2027, 1, 1),
            program_class=None,
        )
        client = self.client_as(self.purchaser)
        response = client.get(f'/api/contracts/{shared.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['items']), 2)
        self.assertEqual(client.get(f'/api/contracts/{hidden.pk}/').status_code, 404)
        payments = client.get('/api/payments/')
        self.assertEqual({row['id'] for row in payments.data['results']}, {shared_payment.pk, direct_payment.pk})
        self.assertEqual(client.post('/api/payments/', {}).status_code, 403)

    def test_department_financier_reads_own_limits_and_can_create_own_contract(self):
        fields = {
            'year': 2027, 'amount': 100, 'status': PlanItemStatus.ACTIVE,
            'functional_class': FunctionalCode.objects.create(code_api='03 12 00 039'),
            'economic_class': ExternalEconomicCode.objects.create(code_api='1 10 03 99'),
            'internal_economic_class': InternalEconomicClassifier.objects.create(code='1100303025'),
        }
        own_limit = DepartmentArticleLimit.objects.create(department=self.department, **fields)
        other_limit = DepartmentArticleLimit.objects.create(department=self.other_department, **fields)
        BudgetCosts.objects.filter(pk=self.own_share.budget_cost_id).update(
            functional_class=fields['functional_class'],
            economic_class=fields['economic_class'],
            internal_economic_class=fields['internal_economic_class'],
        )
        PlanShare.objects.filter(pk=self.own_share.pk).update(shared_cost=40)
        client = self.client_as(self.department_financier)
        result = client.get('/api/department_article_limits/')
        self.assertEqual([row['id'] for row in result.data['results']], [own_limit.pk])
        self.assertEqual(result.data['results'][0]['remaining_amount'], '60.00')
        self.assertEqual(client.get(f'/api/department_article_limits/{other_limit.pk}/').status_code, 404)
        self.assertEqual(client.get('/api/department_article_limits/overspend_summary/').status_code, 403)
        self.assertEqual(client.patch(f'/api/department_article_limits/{own_limit.pk}/', {}).status_code, 403)

        payload = {
            'number': 'Новый', 'supplier': self.supplier.pk, 'total_cost': '50.00',
            'plan_item': self.other_item.pk, 'planned_delivery_date': '2027-12-31',
        }
        self.assertEqual(client.post('/api/contracts/', payload, format='json').status_code, 403)
        payload['plan_item'] = self.own_item.pk
        payload['specification'] = [{
            'plan_share': self.other_share.pk, 'contract_amount': '1.000', 'contract_cost': '50.00',
        }]
        self.assertEqual(client.post('/api/contracts/', payload, format='json').status_code, 403)
        payload['specification'][0]['plan_share'] = self.own_share.pk
        response = client.post('/api/contracts/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(client.patch(f"/api/contracts/{response.data['id']}/", {}).status_code, 403)

    def test_department_creation_requires_central_approval(self):
        client = self.client_as(self.department_financier)
        data = {
            'plan_purchase': self.purchase.pk, 'is_public': False, 'detail': {'title': 'Черновик'},
            'financing': [{'cost': '100.00', 'shares': [
                {'department': self.department.pk, 'shared_cost': '100.00'},
            ]}],
        }
        response = client.post('/api/plan_items/create-with-financing/', data, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        item = PlanItem.objects.get(pk=response.data['id'])
        request = item.change_requests.get()
        self.assertFalse(item.is_active)
        self.assertEqual(request.kind, ChangeRequestKind.PLAN_ITEM_CREATION)
        self.assertEqual(item.details.get().status, PlanItemStatus.DRAFT)
        self.assertEqual(client.get(f'/api/plan_items/{item.pk}/').data['title'], 'Черновик')
        self.assertEqual(client.post(f'/api/change_requests/{request.pk}/submit/').status_code, 200)
        self.assertEqual(client.post(f'/api/change_requests/{request.pk}/approve/').status_code, 403)
        self.assertEqual(
            client.patch(f'/api/plan_items_details/{item.details.get().pk}/', {'title': 'Поздно'}).status_code,
            403,
        )
        central = self.client_as(self.central_financier)
        response = central.post(f'/api/change_requests/{request.pk}/approve/')
        self.assertEqual(response.status_code, 200, response.data)
        request.refresh_from_db()
        item.refresh_from_db()
        self.assertEqual(request.status, ChangeRequestStatus.APPROVED)
        self.assertTrue(item.is_active)
        self.assertEqual(item.details.get().status, PlanItemStatus.ACTIVE)

    def test_department_can_change_own_share_of_shared_position(self):
        PlanShare.objects.create(
            budget_cost=self.own_share.budget_cost, department=self.other_department, shared_cost=0,
        )
        client = self.client_as(self.department_financier)
        url = '/api/change_requests/'
        data = {'plan_item': self.other_item.pk, 'kind': ChangeRequestKind.PLAN_ITEM_CHANGE}
        self.assertEqual(client.post(url, data, format='json').status_code, 404)
        data['plan_item'] = self.own_item.pk
        response = client.post(url, data, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        request = ChangeRequest.objects.get(pk=response.data['id'])
        for share in request.draft_plan_shares.all():
            saved = client.patch(f'/api/plan_shares/{share.pk}/', {'shared_cost': '99.00'}, format='json')
            self.assertEqual(saved.status_code, 200 if share.department == self.department else 403)
        self.assertEqual(client.get('/api/plan_items/', {'department': self.other_department.pk}).status_code, 200)

    def test_purchaser_can_edit_only_own_history_on_assigned_position(self):
        kind = PlanItemHistoryEventType.objects.first()
        other_event = PlanItemHistoryEvent.objects.create(
            plan_item=self.own_item, event_type=kind, user=self.central_financier,
        )
        client = self.client_as(self.purchaser)
        url = '/api/plan_item_history_events/'
        data = {'plan_item': self.other_item.pk, 'event_type': kind.pk}
        self.assertEqual(client.post(url, data, format='json').status_code, 404)
        data['plan_item'] = self.own_item.pk
        response = client.post(url, data, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['user_detail']['id'], self.purchaser.pk)
        self.assertEqual(client.patch(f"{url}{response.data['id']}/", {'note': 'Запись'}).status_code, 200)
        self.assertEqual(client.patch(f'{url}{other_event.pk}/', {'note': 'Чужая запись'}).status_code, 403)
        self.assertEqual(client.delete(f"{url}{response.data['id']}/").status_code, 403)

    def test_department_financier_can_also_act_as_assigned_purchaser(self):
        profile = self.department_financier.profile
        profile.buyer = Buyer.objects.create(shot_name='Финансист', full_name='Финансист-закупщик')
        profile.save()
        self.own_item.details.update(buyer=profile.buyer)
        other_position, _ = self.make_position(self.department)
        client = self.client_as(self.department_financier)
        data = {'plan_item': self.own_item.pk, 'event_type': PlanItemHistoryEventType.objects.first().pk}
        self.assertEqual(client.post('/api/plan_item_history_events/', data, format='json').status_code, 201)
        self.assertEqual(client.get(f'/api/plan_items/{other_position.pk}/').status_code, 200)
        data['plan_item'] = other_position.pk
        self.assertEqual(client.post('/api/plan_item_history_events/', data, format='json').status_code, 404)

    def test_local_department_change_on_published_position_applies_after_approval(self):
        self.own_item.is_public = True
        self.own_item.save(update_fields=['is_public'])
        self.own_item.details.update(purchases_item_id=42)
        client = self.client_as(self.department_financier)
        response = client.post('/api/change_requests/', {
            'plan_item': self.own_item.pk, 'kind': ChangeRequestKind.PLAN_ITEM_CHANGE,
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        request = ChangeRequest.objects.get(pk=response.data['id'])
        share_url = f'/api/plan_shares/{request.draft_plan_shares.get().pk}/'
        self.assertEqual(client.patch(share_url, {'shared_cost': '60.00'}, format='json').status_code, 200)
        self.assertEqual(client.post(f'/api/change_requests/{request.pk}/submit/').status_code, 200)
        central = self.client_as(self.central_financier)
        response = central.post(f'/api/change_requests/{request.pk}/approve/')
        self.assertEqual(response.status_code, 200, response.data)
        active = PlanShare.objects.get(
            budget_cost__plan_item=self.own_item, status=PlanItemStatus.ACTIVE,
        )
        self.assertEqual(active.shared_cost, 60)
