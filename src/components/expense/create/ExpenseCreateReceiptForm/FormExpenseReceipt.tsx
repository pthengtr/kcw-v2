"use client";

import {
  FieldValues,
  Path,
  SubmitHandler,
  UseFormReturn,
} from "react-hook-form";

import {
  Form as _Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { useContext, useEffect, useRef } from "react";
import { ExpenseContext, ExpenseContextType } from "../../ExpenseProvider";
import { ExpenseCreateReceiptFormDefaultType } from "./ExpenseCreateReceiptForm";
import {
  isDirectorAdvanceRefundPayment,
  isSameCalendarDay,
} from "@/lib/expense/payment-date";

interface FormProps<T extends FieldValues> {
  defaultValues: T;
  onSubmit: SubmitHandler<ExpenseCreateReceiptFormDefaultType>;
  getFieldLabel: (field: FieldValues) => string;
  getFormInput: (
    field: FieldValues,
    form: UseFormReturn<ExpenseCreateReceiptFormDefaultType>
  ) => React.ReactNode;
  className?: string;
}

export default function FormExpenseReceipt<T extends FieldValues>({
  defaultValues,
  onSubmit,
  getFieldLabel,
  getFormInput,
  className = "",
}: FormProps<T>) {
  const { formExpenseReceipt: form, selectedPaymentMethod } = useContext(
    ExpenseContext
  ) as ExpenseContextType;

  const fieldNames = Object.keys(defaultValues);

  const receiptDate = form.watch("receipt_date");
  const prevReceiptDateRef = useRef<Date | undefined>(
    receiptDate instanceof Date ? receiptDate : undefined
  );

  // Keep payment_date aligned with bill date while it still tracks the bill
  // (user has not cleared it or picked a different day). Skip for director
  // advance refunds — those stay blank until the real refund date is entered.
  useEffect(() => {
    const prev = prevReceiptDateRef.current;
    const next =
      receiptDate instanceof Date && !Number.isNaN(receiptDate.getTime())
        ? receiptDate
        : undefined;
    prevReceiptDateRef.current = next;

    if (!prev || !next || isSameCalendarDay(prev, next)) return;
    if (isDirectorAdvanceRefundPayment(selectedPaymentMethod)) return;

    const paymentDate = form.getValues("payment_date");
    if (paymentDate instanceof Date && isSameCalendarDay(paymentDate, prev)) {
      form.setValue("payment_date", next);
    }
  }, [form, receiptDate, selectedPaymentMethod]);

  return (
    <_Form {...form}>
      <form
        id="create-expense-receipt-form"
        onSubmit={form.handleSubmit(onSubmit)}
        className={`mx-auto ${className}`}
      >
        {fieldNames.map((name) => (
          <FormField
            key={name}
            control={form.control}
            name={name as Path<ExpenseCreateReceiptFormDefaultType>}
            render={({ field }) => (
              <FormItem className="w-full">
                <FormLabel>{getFieldLabel(field as FieldValues)}</FormLabel>
                <FormControl>
                  {getFormInput(field as FieldValues, form)}
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
      </form>
    </_Form>
  );
}
