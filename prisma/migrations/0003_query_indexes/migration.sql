-- Indexes for the list/query paths (see @@index in schema.prisma).
-- The Go API queries the records JSONB mirror, so it also gets
-- expression/composite indexes for the exact access patterns:
-- collection scan (PK prefix), status/FK filters, label joins
-- (collection,id PK), and full-text-ish search (GIN on data).
CREATE INDEX IF NOT EXISTS "records_data_gin_idx" ON "records" USING gin ("data");
CREATE INDEX IF NOT EXISTS "records_collection_status_idx"
  ON "records" ("collection", (("data" ->> 'status')));
CREATE INDEX IF NOT EXISTS "records_collection_project_idx"
  ON "records" ("collection", (("data" ->> 'projectId')));
CREATE INDEX IF NOT EXISTS "records_collection_customer_idx"
  ON "records" ("collection", (("data" ->> 'customerId')));
CREATE INDEX IF NOT EXISTS "records_collection_employee_idx"
  ON "records" ("collection", (("data" ->> 'employeeId')));
CREATE INDEX IF NOT EXISTS "records_collection_department_idx"
  ON "records" ("collection", (("data" ->> 'departmentId')));

-- Relational-model indexes mirroring schema.prisma @@index.
CREATE INDEX IF NOT EXISTS "Task_projectId_status_idx" ON "Task" ("projectId", "status");
CREATE INDEX IF NOT EXISTS "Task_assignedTo_status_idx" ON "Task" ("assignedTo", "status");
CREATE INDEX IF NOT EXISTS "Task_status_idx" ON "Task" ("status");
CREATE INDEX IF NOT EXISTS "Order_status_createdAt_idx" ON "Order" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Order_customerId_status_idx" ON "Order" ("customerId", "status");
CREATE INDEX IF NOT EXISTS "Product_brandId_idx" ON "Product" ("brandId");
CREATE INDEX IF NOT EXISTS "Employee_departmentId_idx" ON "Employee" ("departmentId");
CREATE INDEX IF NOT EXISTS "Project_departmentId_status_idx" ON "Project" ("departmentId", "status");
CREATE INDEX IF NOT EXISTS "LeaveRequest_employeeId_status_idx" ON "LeaveRequest" ("employeeId", "status");
CREATE INDEX IF NOT EXISTS "Expense_employeeId_status_idx" ON "Expense" ("employeeId", "status");
CREATE INDEX IF NOT EXISTS "Comment_commentableType_commentableId_idx"
  ON "Comment" ("commentableType", "commentableId");
CREATE INDEX IF NOT EXISTS "Timesheet_employeeId_idx" ON "Timesheet" ("employeeId");
CREATE INDEX IF NOT EXISTS "Timesheet_projectId_idx" ON "Timesheet" ("projectId");
