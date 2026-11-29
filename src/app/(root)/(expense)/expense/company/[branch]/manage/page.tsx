import ExpenseSummaryPage from "@/components/expense/manage/ExpenseSummaryPage";
import { ROLE_ADMIN } from "@/lib/auth/rbac-pages";
import { getMyPageAccess } from "@/lib/auth/page-access";

export default async function Summary() {
  const { roleKeys } = await getMyPageAccess();
  const canIssuePv = roleKeys.includes(ROLE_ADMIN);
  return <ExpenseSummaryPage canIssuePv={canIssuePv} />;
}
