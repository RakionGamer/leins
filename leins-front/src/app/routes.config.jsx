import { lazy } from 'react';

// paginas
const Login = lazy(() => import('../pages/Login'));
const ClientLogin = lazy(() => import('../pages/ClientLogin'));
const Home = lazy(() => import('../pages/Home'));
const EntitiesPage = lazy(() => import('../pages/entities/EntitiesPage'));
const BankCartolasPage = lazy(() => import('../pages/bank/BankCartolasPage'));
const BankAccountsPage = lazy(() => import('../pages/bank/BankAccountsPage'));
const PurchaseInvoices = lazy(() => import('../pages/egress/PurchaseInvoices'));
const RemunerationsPage = lazy(() => import('../pages/egress/RemunerationsPage'));
const SalesHonorariumReceipts = lazy(() => import('../pages/income/SalesHonorariumReceipts'));
const SalesBoletas = lazy(() => import('../pages/income/SalesBoletas'));
const Receivables = lazy(() => import('../pages/income/Receivables'));
const Payables = lazy(() => import('../pages/egress/Payables'));
const Profile = lazy(() => import('../pages/profile/Profile'));
const ProfileEdit = lazy(() => import('../pages/profile/ProfileEdit'));
const ForgotPassword = lazy(() => import('../pages/auth/ForgotPassword'));
const ResetPassword = lazy(() => import('../pages/auth/ResetPassword'));
const SuperAdminList = lazy(() => import('../pages/superAdmin/SuperAdminList'));
const SuperAdminCreate = lazy(() => import('../pages/superAdmin/SuperAdminCreate'));
const SuperAdminEdit = lazy(() => import('../pages/superAdmin/SuperAdminEdit'));
const AccountingAccounts = lazy(() => import('../pages/accounting/AccountingAccounts'));
const AccountingEntries = lazy(() => import('../pages/accounting/AccountingEntries'));
const AccountingRules = lazy(() => import('../pages/accounting/AccountingRules'));
const AccountingBalances = lazy(() => import('../pages/accounting/AccountingBalances'));
const IncomeStatement = lazy(() => import('../pages/accounting/IncomeStatement'));
const CashFlow = lazy(() => import('../pages/accounting/CashFlow'));

// layout y fallback
const DashboardLayout = lazy(() => import('../layouts/DashboardLayout'));
const Stub = lazy(() => import('../components/Stub'));

export const routesConfig = [
   // publicas
   { path: '/login', element: <Login />, public: true },
   { path: '/portal/login', element: <ClientLogin />, public: true },

   // privadas (arbol con layout)
   {
      path: '/',
      private: true,
      layout: <DashboardLayout />,
      children: [
         { index: true, element: <Home /> },
         { path: 'dashboard', element: <Home /> },
         { path: 'entities', element: <EntitiesPage /> },
         { path: 'super-admin', element: <SuperAdminList /> },
         { path: 'super-admin/create', element: <SuperAdminCreate /> },
         { path: 'super-admin/edit/:id', element: <SuperAdminEdit /> },
         { path: 'bank/cartolas', element: <BankCartolasPage /> },
         { path: 'bank/accounts', element: <BankAccountsPage /> },
         { path: 'expenses/purchases', element: <PurchaseInvoices /> },
         { path: 'expenses/remunerations', element: <RemunerationsPage /> },
         { path: 'expenses/payables', element: <Payables /> },
         { path: 'expenses/honorarium-receipts', element: <SalesHonorariumReceipts /> },
         { path: 'income/sales-honorarium-receipts', element: <SalesHonorariumReceipts /> },
         { path: 'income/sales-boletas', element: <SalesBoletas /> },
         { path: 'income/receivables', element: <Receivables /> },
         { path: 'accounting/entries', element: <AccountingEntries /> },
         { path: 'accounting/accounts', element: <AccountingAccounts /> },
         { path: 'accounting/rules', element: <AccountingRules /> },
         { path: 'accounting/balances', element: <AccountingBalances /> },
         { path: 'accounting/income-statement', element: <IncomeStatement /> },
         { path: 'accounting/cash-flow', element: <CashFlow /> },
         { path: 'profile', element: <Profile /> },
         { path: 'profile/edit', element: <ProfileEdit /> },
         { path: '*', element: <Stub title="No encontrado" /> },
      ],
   },
   {
      path: '/forgot-password',
      element: <ForgotPassword />,
      public: true,
   },
   {
      path: '/auth/reset-password',
      element: <ResetPassword />,
      public: true,
   },
];

// 👇 agrega/quita aquí las rutas que deben llevar ?entityId=
export const entityScopedPaths = new Set([
   '/dashboard',
   '/bank/cartolas',
   '/bank/accounts',
   '/expenses/purchases',
   '/expenses/remunerations',
   '/expenses/payables',
   '/expenses/honorarium-receipts',
   '/income/sales-boletas',
   '/income/receivables',
   '/income/sales-honorarium-receipts',
   '/accounting/entries',
   '/accounting/accounts',
   '/accounting/rules',
   '/accounting/balances',
   '/accounting/income-statement',
   '/accounting/cash-flow',
]);
