import { forbidden, notFound } from './errors.js';
import type { Pool } from './db.js';

export const JOB_SELECT = `
  SELECT j.*, c.name AS company_name, c.website AS company_website, c.logo_url AS company_logo_url,
         EXISTS (
           SELECT 1 FROM company_members cm
           JOIN users u ON u.id = cm.user_id
           WHERE cm.company_id = j.company_id AND u.suspended_at IS NOT NULL
         ) AS company_suspended
  FROM jobs j
  JOIN companies c ON c.id = j.company_id
`;

export const SUSPENDED_COMPANY_FILTER = `
  NOT EXISTS (
    SELECT 1 FROM company_members scm
    JOIN users su ON su.id = scm.user_id
    WHERE scm.company_id = j.company_id AND su.suspended_at IS NOT NULL
  )
`;

export const REPORT_SELECT = `
  SELECT r.*, j.title AS job_title, j.company_id AS job_company_id, j.hidden_at AS job_hidden_at,
         c.name AS job_company_name, u.email AS reporter_email, u.deleted_at AS reporter_deleted_at
  FROM reports r
  JOIN jobs j ON j.id = r.job_id
  JOIN companies c ON c.id = j.company_id
  LEFT JOIN users u ON u.id = r.reporter_id
`;

export type MemberRole = 'owner' | 'member';

export async function getMembership(pool: Pool, companyId: string, userId: string): Promise<MemberRole | null> {
  const result = await pool.query(
    'SELECT role FROM company_members WHERE company_id = $1 AND user_id = $2',
    [companyId, userId],
  );
  if (result.rowCount === 0) return null;
  return result.rows[0].role as MemberRole;
}

export async function requireMembership(
  pool: Pool,
  companyId: string,
  userId: string,
  required?: MemberRole,
): Promise<MemberRole> {
  const company = await pool.query('SELECT id FROM companies WHERE id = $1', [companyId]);
  if (company.rowCount === 0) throw notFound('Company not found');
  const role = await getMembership(pool, companyId, userId);
  if (!role) throw forbidden('You are not a member of this company');
  if (required === 'owner' && role !== 'owner') throw forbidden('Only company owners can perform this action');
  return role;
}

export async function getCompanyJobOr404(pool: Pool, jobId: string): Promise<Record<string, any>> {
  const result = await pool.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
  if (result.rowCount === 0) throw notFound('Job not found');
  return result.rows[0];
}

export const APPLICATION_SELECT = `
  SELECT a.*, j.title AS job_title, j.company_id AS job_company_id, c.name AS job_company_name,
         j.status AS job_status, j.expires_at AS job_expires_at, j.hidden_at AS job_hidden_at
  FROM applications a
  JOIN jobs j ON j.id = a.job_id
  JOIN companies c ON c.id = j.company_id
`;

export async function getApplicationOr404(pool: Pool, applicationId: string): Promise<Record<string, any>> {
  const result = await pool.query(`${APPLICATION_SELECT} WHERE a.id = $1`, [applicationId]);
  if (result.rowCount === 0) throw notFound('Application not found');
  return result.rows[0];
}
