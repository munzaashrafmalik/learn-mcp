import { z } from 'zod';
import { createNeonClient } from './database';

export interface ToolEnv {
  NEON_DATABASE_URL: string;
}

/**
 * Tool 1: Describe the database schema
 */
export async function describeSchema(env: ToolEnv, orgId: string) {
  const sql = createNeonClient(env);

  // Neon uses tagged template literals, not parameterized queries
  const columns = await sql`
    SELECT
      table_name,
      column_name,
      data_type,
      is_nullable,
      column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN ('customers', 'categories', 'products', 'orders', 'order_items', 'staging_sales')
    ORDER BY table_name, ordinal_position
  `;

  // Group by table
  const schema: Record<string, any[]> = {};
  for (const col of columns) {
    const table = col.table_name as string;
    if (!schema[table]) {
      schema[table] = [];
    }
    schema[table].push({
      column: col.column_name,
      type: col.data_type,
      nullable: col.is_nullable === 'YES',
      default: col.column_default,
    });
  }

  return {
    text: `Schema for sales database (${Object.keys(schema).length} tables)`,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(schema, null, 2),
      },
    ],
  };
}

/**
 * Tool 2: Answer predefined business questions with fixed SQL
 * Never lets the model write SQL - all queries are pre-reviewed
 */
export const answerBusinessQuestionSchema = z.object({
  question: z.enum([
    'monthly_revenue',
    'top_products',
    'best_customers',
    'revenue_by_category',
    'recent_orders',
  ]).describe('Which business question to answer'),
});

export async function answerBusinessQuestion(
  env: ToolEnv,
  orgId: string,
  input: z.infer<typeof answerBusinessQuestionSchema>
) {
  const sql = createNeonClient(env);
  let result: any[];
  let description: string;

  // All queries filtered by org_id using Neon's tagged template syntax
  switch (input.question) {
    case 'monthly_revenue':
      description = 'Total revenue by month';
      result = await sql`
        SELECT
          TO_CHAR(o.order_date, 'YYYY-MM') as month,
          SUM(oi.line_total) as total_revenue,
          COUNT(DISTINCT o.id) as order_count
        FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        WHERE o.org_id = ${orgId}
        GROUP BY TO_CHAR(o.order_date, 'YYYY-MM')
        ORDER BY month DESC
      `;
      break;

    case 'top_products':
      description = 'Best-selling products by revenue';
      result = await sql`
        SELECT
          p.name as product,
          c.name as category,
          SUM(oi.quantity) as units_sold,
          SUM(oi.line_total) as total_revenue
        FROM order_items oi
        JOIN products p ON p.id = oi.product_id
        JOIN categories c ON c.id = p.category_id
        WHERE oi.org_id = ${orgId}
        GROUP BY p.name, c.name
        ORDER BY total_revenue DESC
        LIMIT 10
      `;
      break;

    case 'best_customers':
      description = 'Top customers by total spend';
      result = await sql`
        SELECT
          c.name as customer,
          c.city,
          c.country,
          COUNT(DISTINCT o.id) as order_count,
          SUM(oi.line_total) as total_spent
        FROM customers c
        JOIN orders o ON o.customer_id = c.id
        JOIN order_items oi ON oi.order_id = o.id
        WHERE c.org_id = ${orgId}
        GROUP BY c.name, c.city, c.country
        ORDER BY total_spent DESC
        LIMIT 10
      `;
      break;

    case 'revenue_by_category':
      description = 'Revenue breakdown by product category';
      result = await sql`
        SELECT
          c.name as category,
          SUM(oi.line_total) as total_revenue,
          COUNT(DISTINCT oi.order_id) as orders,
          SUM(oi.quantity) as units_sold
        FROM categories c
        JOIN products p ON p.category_id = c.id
        JOIN order_items oi ON oi.product_id = p.id
        WHERE c.org_id = ${orgId}
        GROUP BY c.name
        ORDER BY total_revenue DESC
      `;
      break;

    case 'recent_orders':
      description = 'Most recent orders with customer and total';
      result = await sql`
        SELECT
          o.id as order_id,
          o.order_date,
          cu.name as customer,
          cu.city,
          COUNT(oi.id) as line_items,
          SUM(oi.line_total) as order_total
        FROM orders o
        JOIN customers cu ON cu.id = o.customer_id
        LEFT JOIN order_items oi ON oi.order_id = o.id
        WHERE o.org_id = ${orgId}
        GROUP BY o.id, o.order_date, cu.name, cu.city
        ORDER BY o.order_date DESC
        LIMIT 20
      `;
      break;

    default:
      throw new Error(`Unknown question: ${input.question}`);
  }

  return {
    text: `${description}: ${result.length} rows`,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}

/**
 * Tool 3: Compare flat vs normalized design
 * Demonstrates why normalization matters by showing the same question
 * answered against both schemas
 */
export const compareDesignsSchema = z.object({
  question: z.enum(['customer_city']).describe('Which comparison to run'),
});

export async function compareDesigns(
  env: ToolEnv,
  orgId: string,
  input: z.infer<typeof compareDesignsSchema>
) {
  const sql = createNeonClient(env);

  if (input.question === 'customer_city') {
    // Query 1: Flat table (may have inconsistent cities for same customer)
    const flatResult = await sql`
      SELECT DISTINCT customer_name, customer_city
      FROM staging_sales
      WHERE org_id = ${orgId}
      ORDER BY customer_name
    `;

    // Query 2: Normalized table (city stored once per customer)
    const normalizedResult = await sql`
      SELECT name as customer_name, city as customer_city
      FROM customers
      WHERE org_id = ${orgId}
      ORDER BY name
    `;

    return {
      text: `Comparison: ${flatResult.length} rows from flat table, ${normalizedResult.length} from normalized`,
      content: [
        {
          type: 'text' as const,
          text: `### Flat table (staging_sales):\n${JSON.stringify(flatResult, null, 2)}\n\n### Normalized table (customers):\n${JSON.stringify(normalizedResult, null, 2)}\n\n**Why normalization matters:** In the flat table, the same customer might appear with different cities if data entry was inconsistent. The normalized table stores each customer once, eliminating contradictions.`,
        },
      ],
    };
  }

  throw new Error(`Unknown comparison: ${input.question}`);
}
