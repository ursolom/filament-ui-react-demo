CREATE TABLE IF NOT EXISTS "User" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "emailVerifiedAt" text,
  "password" text,
  "rememberToken" text,
  "teamIds" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Team" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Brand" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "website" text,
  "description" text,
  "position" double precision NOT NULL,
  "isVisible" boolean NOT NULL,
  "seoTitle" text,
  "seoDescription" text,
  "sort" double precision NOT NULL,
  "addressIds" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ProductCategory" (
  "id" text NOT NULL,
  "parentId" text,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "position" double precision NOT NULL,
  "isVisible" boolean NOT NULL,
  "seoTitle" text,
  "seoDescription" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Product" (
  "id" text NOT NULL,
  "brandId" text NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "sku" text NOT NULL,
  "barcode" text NOT NULL,
  "description" text,
  "qty" double precision NOT NULL,
  "securityStock" double precision NOT NULL,
  "featured" boolean NOT NULL,
  "isVisible" boolean NOT NULL,
  "oldPrice" double precision,
  "price" double precision NOT NULL,
  "cost" double precision NOT NULL,
  "type" text,
  "backorder" boolean NOT NULL,
  "requiresShipping" boolean NOT NULL,
  "publishedAt" text,
  "seoTitle" text,
  "seoDescription" text,
  "weightValue" double precision,
  "weightUnit" text,
  "heightValue" double precision,
  "heightUnit" text,
  "widthValue" double precision,
  "widthUnit" text,
  "depthValue" double precision,
  "depthUnit" text,
  "volumeValue" double precision,
  "volumeUnit" text,
  "categoryIds" jsonb NOT NULL,
  "images" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Customer" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "photo" text,
  "phone" text NOT NULL,
  "birthday" text,
  "addressIds" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "deletedAt" timestamptz,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Order" (
  "id" text NOT NULL,
  "customerId" text,
  "number" text NOT NULL,
  "totalPrice" double precision NOT NULL,
  "status" text NOT NULL,
  "shippingPrice" double precision NOT NULL,
  "shippingMethod" text NOT NULL,
  "notes" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "deletedAt" timestamptz,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "OrderItem" (
  "id" text NOT NULL,
  "orderId" text,
  "productId" text NOT NULL,
  "qty" double precision NOT NULL,
  "unitPrice" double precision NOT NULL,
  "sort" double precision NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "OrderAddress" (
  "id" text NOT NULL,
  "addressableType" text NOT NULL,
  "addressableId" text NOT NULL,
  "country" text NOT NULL,
  "street" text NOT NULL,
  "city" text NOT NULL,
  "state" text NOT NULL,
  "zip" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Payment" (
  "id" text NOT NULL,
  "orderId" text NOT NULL,
  "reference" text NOT NULL,
  "provider" text NOT NULL,
  "method" text NOT NULL,
  "amount" double precision NOT NULL,
  "currency" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Address" (
  "id" text NOT NULL,
  "country" text,
  "street" text,
  "city" text,
  "state" text,
  "zip" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Author" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "photo" text,
  "bio" text,
  "githubHandle" text,
  "twitterHandle" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PostCategory" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "isVisible" boolean NOT NULL,
  "seoTitle" text,
  "seoDescription" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Post" (
  "id" text NOT NULL,
  "authorId" text NOT NULL,
  "postCategoryId" text NOT NULL,
  "title" text NOT NULL,
  "slug" text NOT NULL,
  "content" text NOT NULL,
  "publishedAt" text,
  "seoTitle" text,
  "seoDescription" text,
  "tags" jsonb NOT NULL,
  "image" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Comment" (
  "id" text NOT NULL,
  "customerId" text,
  "commentableType" text NOT NULL,
  "commentableId" text NOT NULL,
  "title" text,
  "content" text,
  "isVisible" boolean NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Department" (
  "id" text NOT NULL,
  "parentId" text,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "budget" double precision NOT NULL,
  "headcountLimit" double precision NOT NULL,
  "color" text NOT NULL,
  "isActive" boolean NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Employee" (
  "id" text NOT NULL,
  "departmentId" text NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text NOT NULL,
  "dateOfBirth" text NOT NULL,
  "hireDate" text NOT NULL,
  "jobTitle" text NOT NULL,
  "employmentType" text NOT NULL,
  "salary" double precision NOT NULL,
  "hourlyRate" double precision NOT NULL,
  "teamColor" text NOT NULL,
  "skills" jsonb NOT NULL,
  "metadata" text NOT NULL,
  "isActive" boolean NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "deletedAt" timestamptz,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LeaveRequest" (
  "id" text NOT NULL,
  "employeeId" text NOT NULL,
  "approverId" text,
  "type" text NOT NULL,
  "status" text NOT NULL,
  "startDate" text NOT NULL,
  "endDate" text NOT NULL,
  "startTime" text,
  "endTime" text,
  "daysRequested" double precision NOT NULL,
  "reason" text,
  "reviewerNotes" text,
  "reviewedAt" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Project" (
  "id" text NOT NULL,
  "departmentId" text NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL,
  "description" text,
  "color" text NOT NULL,
  "status" text NOT NULL,
  "priority" text NOT NULL,
  "budget" double precision NOT NULL,
  "spent" double precision NOT NULL,
  "estimatedHours" double precision NOT NULL,
  "actualHours" double precision NOT NULL,
  "startDate" text NOT NULL,
  "endDate" text NOT NULL,
  "plan" jsonb NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "deletedAt" timestamptz,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Task" (
  "id" text NOT NULL,
  "projectId" text NOT NULL,
  "assignedTo" text,
  "title" text NOT NULL,
  "description" text,
  "status" text NOT NULL,
  "priority" text NOT NULL,
  "estimatedHours" double precision NOT NULL,
  "actualHours" double precision NOT NULL,
  "dueDate" text,
  "completedAt" text,
  "labels" jsonb NOT NULL,
  "sort" double precision NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Timesheet" (
  "id" text NOT NULL,
  "employeeId" text NOT NULL,
  "taskId" text,
  "projectId" text NOT NULL,
  "date" text NOT NULL,
  "hours" double precision NOT NULL,
  "minutes" double precision NOT NULL,
  "description" text,
  "isBillable" boolean NOT NULL,
  "hourlyRate" double precision NOT NULL,
  "totalCost" double precision NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Expense" (
  "id" text NOT NULL,
  "employeeId" text NOT NULL,
  "projectId" text,
  "expenseNumber" text NOT NULL,
  "status" text NOT NULL,
  "category" text NOT NULL,
  "description" text,
  "totalAmount" double precision NOT NULL,
  "currency" text NOT NULL,
  "submittedAt" text,
  "approvedAt" text,
  "approvedBy" text,
  "receiptPath" text,
  "notes" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ExpenseLine" (
  "id" text NOT NULL,
  "expenseId" text NOT NULL,
  "description" text NOT NULL,
  "amount" double precision NOT NULL,
  "quantity" double precision NOT NULL,
  "unitPrice" double precision NOT NULL,
  "date" text NOT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DatabaseNotification" (
  "id" text NOT NULL,
  "userId" text NOT NULL,
  "title" text NOT NULL,
  "body" text,
  "status" text,
  "actions" jsonb,
  "readAt" text,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS records (
  "collection" text NOT NULL,
  "id" text NOT NULL,
  "data" jsonb NOT NULL,
  PRIMARY KEY ("collection", "id")
);

CREATE TABLE IF NOT EXISTS app_state (
  "id" integer NOT NULL,
  "data" jsonb NOT NULL,
  PRIMARY KEY ("id")
);
