import ExpenseSummaryPage from "@/components/expense/manage/ExpenseSummaryPage";

export default async function Summary() {
  // Any signed-in expense user (page already gated by expense access) can issue
  // director-refund PVs; the RPC enforces method + series rules.
  return <ExpenseSummaryPage canIssuePv />;
}
