-- Mission Engine (Update 3.0): a shift can be a multi-step mission from a template.
-- progress = JSON array of step scores in permille, appended one step at a time by the server.
ALTER TABLE job_shifts ADD COLUMN template TEXT;
ALTER TABLE job_shifts ADD COLUMN progress TEXT;
CREATE INDEX idx_shifts_template ON job_shifts(user_id, template, id);
