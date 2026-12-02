-- General expense bills: staff pick original expense images (pictures bucket) to
-- act as the tax invoice. Rows only reference the source file by name; nothing is
-- copied, and deleting a row never touches the original image.
create table if not exists ops.vat_line_expense_invoice_images (
  line_key text not null references ops.vat_line_evidence (line_key) on delete cascade,
  image_name text not null,
  selected_by uuid,
  selected_at timestamptz not null default now(),
  primary key (line_key, image_name)
);

alter table ops.vat_line_expense_invoice_images enable row level security;

grant select, insert, update, delete on ops.vat_line_expense_invoice_images to service_role;

notify pgrst, 'reload schema';
