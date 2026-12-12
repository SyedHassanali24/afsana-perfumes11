import { useMemo } from "react";
import { useAuth } from "../../src/auth/AuthContext";
import AnalyticsStudio from "./AnalyticsStudio";
import EmployeeAnalyticsDashboard from "./EmployeeAnalyticsDashboard";

export default function AnalyticsPage() {
  const { can } = useAuth();
  const access = useMemo(() => ({
    website: can("websiteAnalytics.view"),
    sales: can("salesAnalytics.view"),
    products: can("productAnalytics.view"),
    customers: can("customerAnalytics.view"),
  }), [can]);
  const all = access.website && access.sales && access.products && access.customers;
  return all ? <AnalyticsStudio /> : <EmployeeAnalyticsDashboard access={access} />;
}
