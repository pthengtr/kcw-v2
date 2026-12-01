import ExpenseSummaryPage from "@/components/expense/manage/ExpenseSummaryPage";

export default async function Summary() {
  // Any signed-in expense user (page already gated by expense access) can
  // manually issue a PV for any payment method. The RPC keeps the existing
  // series and refuses a second number.
  return <ExpenseSummaryPage canIssuePv />;
}
