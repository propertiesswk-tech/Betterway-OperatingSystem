/** Expenses, as `/api/v1/expenses` sends them. */
export type ExpenseAction = 'approve' | 'reject' | 'claim' | 'pay' | 'cancel' | 'accept' | 'decline' | 'received';
export interface Expense {
  kind: 'company' | 'staff';
  id: number;
  no: string;
  date: string;
  from: string;
  to: string;
  category: string;
  description: string;
  amount: number;
  status: string;
  reply: string;
  receiptFile: { name: string; mime: string } | null;
  canAddReceipt: boolean;
  mine: boolean;
  actions: ExpenseAction[];
}
export interface Expenses {
  company: Expense[];
  staff: Expense[];
  approver: boolean;
  seesOthers: boolean;
  categories: string[];
  people: { id: number; name: string }[];
}

export const money = (n: number) => `AED ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
