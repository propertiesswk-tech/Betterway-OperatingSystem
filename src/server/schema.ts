import crypto from 'node:crypto'
import { db, q, qi, tx, onPg, columnsOf, tableExists } from './db'
import { ENTITY_LIST } from '../shared/entities'
import type { EntityDef, FieldDef } from '../shared/types'
import { nowIso } from './util'

/** `needs` names a record table the step corrects: a new database has nothing to correct yet. */
export const MIGRATIONS: { id: string; sql: string; needs?: string }[] = [
  {
    id: '001_core_system_tables',
    sql: `
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT,
      device_id TEXT,
      pw_fingerprint TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS ix_sessions_device ON sessions(device_id);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      user_id INTEGER,
      user_name TEXT,
      entity TEXT NOT NULL,
      record_id INTEGER,
      record_label TEXT,
      action TEXT NOT NULL,
      changes TEXT,
      ip TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_audit_entity ON audit_log(entity, record_id);
    CREATE INDEX IF NOT EXISTS ix_audit_at ON audit_log(at);

    CREATE TABLE IF NOT EXISTS login_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      email TEXT,
      user_id INTEGER,
      success INTEGER NOT NULL,
      reason TEXT,
      ip TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_login_events_user ON login_events(user_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      body TEXT,
      link TEXT,
      read_at TEXT,
      created_at TEXT NOT NULL,
      dedupe_key TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_notif_user ON notifications(user_id, read_at);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_comments_rec ON comments(entity, record_id);

    CREATE TABLE IF NOT EXISTS record_refs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      ref_type TEXT NOT NULL,
      ref_value TEXT NOT NULL,
      note TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_refs_rec ON record_refs(entity, record_id);
    CREATE INDEX IF NOT EXISTS ix_refs_val ON record_refs(ref_value);

    CREATE TABLE IF NOT EXISTS record_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      tag TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      UNIQUE(entity, record_id, tag)
    );

    CREATE TABLE IF NOT EXISTS record_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      to_entity TEXT NOT NULL,
      to_id INTEGER NOT NULL,
      note TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      UNIQUE(entity, record_id, to_entity, to_id)
    );

    CREATE TABLE IF NOT EXISTS record_likes (
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY(entity, record_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS video_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      room TEXT NOT NULL,
      url TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_video_rec ON video_calls(entity, record_id);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sequences (
      key TEXT PRIMARY KEY,
      value INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      webhook_id INTEGER NOT NULL,
      event TEXT NOT NULL,
      status INTEGER,
      ok INTEGER,
      response TEXT,
      at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approval_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      requested_by INTEGER NOT NULL,
      requested_at TEXT NOT NULL,
      status TEXT NOT NULL,
      decided_by INTEGER,
      decided_at TEXT,
      reason TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ix_approval_pending ON approval_requests(entity, record_id) WHERE status = 'Pending';

    CREATE TABLE IF NOT EXISTS email_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      from_addr TEXT NOT NULL DEFAULT '',
      to_addr TEXT NOT NULL DEFAULT '',
      cc_addr TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_email_drafts_user ON email_drafts(user_id, updated_at);

    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      created INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      imported_by INTEGER,
      imported_at TEXT NOT NULL,
      UNIQUE(entity, file_hash)
    );

    CREATE TABLE IF NOT EXISTS lead_source_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      lead_id INTEGER,
      new_lead INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS share_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      entity TEXT NOT NULL,
      ref_ids TEXT NOT NULL,
      title TEXT,
      client_name TEXT,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      last_viewed_at TEXT
    );
    `,
  },
  {
    id: '002_mobile_attendance_and_qr',
    sql: `
    CREATE TABLE IF NOT EXISTS mobile_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      employee_id INTEGER,
      device_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      platform TEXT,
      model TEXT,
      manufacturer TEXT,
      os_version TEXT,
      app_version TEXT,
      biometric_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Trusted',
      last_ip TEXT,
      last_seen_at TEXT NOT NULL,
      registered_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_reason TEXT,
      UNIQUE(user_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS ix_mob_dev_user ON mobile_devices(user_id, status);

    CREATE TABLE IF NOT EXISTS staff_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      label TEXT,
      platform TEXT,
      app_version TEXT,
      biometric_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Pending',
      first_seen TEXT NOT NULL,
      last_seen TEXT NOT NULL,
      decided_by INTEGER,
      revoked_at TEXT,
      revoked_reason TEXT,
      UNIQUE(user_id, device_id)
    );

    CREATE TABLE IF NOT EXISTS reception_qr_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_code TEXT NOT NULL UNIQUE,
      short_code TEXT NOT NULL,
      branch_id INTEGER,
      office_network_hint TEXT,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      scans_count INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS ix_qr_tok_exp ON reception_qr_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS qr_used_nonces (
      nonce_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      window_id INTEGER NOT NULL,
      used_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_qr_nonce_exp ON qr_used_nonces(expires_at);

    CREATE TABLE IF NOT EXISTS duty_location_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      field_session_id INTEGER NOT NULL,
      employee_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      device_id TEXT,
      points_json TEXT NOT NULL,
      points_count INTEGER NOT NULL DEFAULT 1,
      last_lat TEXT,
      last_lng TEXT,
      accuracy_m REAL,
      battery_pct INTEGER,
      network_type TEXT,
      recorded_at TEXT NOT NULL,
      received_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_duty_batch_session ON duty_location_batches(field_session_id, received_at);

    CREATE TABLE IF NOT EXISTS staff_live_locations (
      user_id INTEGER PRIMARY KEY,
      employee_id INTEGER,
      field_session_id INTEGER,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy_m REAL,
      speed_mps REAL,
      heading REAL,
      battery_pct INTEGER,
      purpose TEXT,
      community TEXT,
      is_flagged INTEGER NOT NULL DEFAULT 0,
      flag_reason TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_staff_live_updated ON staff_live_locations(updated_at);

    CREATE TABLE IF NOT EXISTS workday_states (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      employee_id INTEGER,
      work_date TEXT NOT NULL,
      presence_mode TEXT NOT NULL DEFAULT 'Office Work',
      break_started_at TEXT,
      break_minutes INTEGER NOT NULL DEFAULT 0,
      checklist_json TEXT,
      onboarding_json TEXT,
      exit_json TEXT,
      handover_to_user_id INTEGER,
      handover_notes TEXT,
      safety_confirmed_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS offline_sync_queue_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      device_id TEXT,
      action_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      result_json TEXT,
      queued_at TEXT NOT NULL,
      synced_at TEXT NOT NULL
    );
    `,
  },
  {
    id: '003_inside_chat_pbx_push',
    sql: `
    CREATE TABLE IF NOT EXISTS chat_threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT,
      kind TEXT NOT NULL,
      description TEXT,
      announce INTEGER NOT NULL DEFAULT 0,
      system_key TEXT,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_members (
      thread_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      last_read_id INTEGER NOT NULL DEFAULT 0,
      last_delivered_id INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      muted INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT,
      PRIMARY KEY (thread_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS chat_members_user ON chat_members(user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'text',
      body TEXT NOT NULL,
      reply_to_id INTEGER,
      forwarded INTEGER NOT NULL DEFAULT 0,
      file_stored TEXT,
      file_name TEXT,
      file_mime TEXT,
      file_size INTEGER,
      edited_at TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages(thread_id, id);

    CREATE TABLE IF NOT EXISTS chat_reactions (
      message_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      device_id TEXT,
      channel TEXT NOT NULL DEFAULT 'web_push',
      endpoint_or_token TEXT NOT NULL UNIQUE,
      p256dh TEXT,
      auth_secret TEXT,
      user_agent TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_push_sub_user ON push_subscriptions(user_id, active);
    CREATE INDEX IF NOT EXISTS ix_push_sub_device ON push_subscriptions(device_id);

    CREATE TABLE IF NOT EXISTS pbx_extensions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      extension_no TEXT NOT NULL UNIQUE,
      pbx_id TEXT NOT NULL DEFAULT '',
      sip_login TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL DEFAULT '',
      caller_id TEXT NOT NULL DEFAULT '',
      recording_enabled INTEGER NOT NULL DEFAULT 1,
      is_default_responsible INTEGER NOT NULL DEFAULT 0,
      is_online INTEGER NOT NULL DEFAULT 0,
      webrtc_key_enc TEXT NOT NULL DEFAULT '',
      webrtc_key_expires_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_pbx_ext_user ON pbx_extensions(user_id);
    CREATE INDEX IF NOT EXISTS ix_pbx_ext_no ON pbx_extensions(extension_no);

    CREATE TABLE IF NOT EXISTS pbx_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pbx_call_id TEXT NOT NULL UNIQUE,
      call_id_with_rec TEXT,
      direction TEXT NOT NULL DEFAULT 'in',
      event_state TEXT NOT NULL DEFAULT 'ringing',
      caller_id TEXT NOT NULL DEFAULT '',
      called_did TEXT NOT NULL DEFAULT '',
      destination TEXT NOT NULL DEFAULT '',
      internal_ext TEXT NOT NULL DEFAULT '',
      user_id INTEGER,
      contact_name TEXT,
      party_id INTEGER,
      lead_id INTEGER,
      is_vault_masked INTEGER NOT NULL DEFAULT 0,
      vault_lead_id INTEGER,
      vault_ref TEXT NOT NULL DEFAULT '',
      disposition TEXT NOT NULL DEFAULT '',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      is_recorded INTEGER NOT NULL DEFAULT 0,
      recording_url TEXT,
      recording_expires_at TEXT,
      started_at TEXT NOT NULL,
      answered_at TEXT,
      ended_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      raw_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_pbx_calls_user ON pbx_calls(user_id, started_at);
    CREATE INDEX IF NOT EXISTS ix_pbx_calls_ext ON pbx_calls(internal_ext, started_at);
    CREATE INDEX IF NOT EXISTS ix_pbx_calls_started ON pbx_calls(started_at);
    CREATE INDEX IF NOT EXISTS ix_pbx_calls_vault ON pbx_calls(is_vault_masked, vault_lead_id);

    CREATE TABLE IF NOT EXISTS pbx_sms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      direction TEXT NOT NULL DEFAULT 'out',
      phone TEXT NOT NULL,
      sender_id TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sent',
      cost REAL,
      parts INTEGER DEFAULT 1,
      error TEXT,
      user_id INTEGER,
      contact_name TEXT,
      party_id INTEGER,
      lead_id INTEGER,
      is_vault_masked INTEGER NOT NULL DEFAULT 0,
      vault_lead_id INTEGER,
      vault_ref TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_pbx_sms_phone ON pbx_sms(phone, id);
    CREATE INDEX IF NOT EXISTS ix_pbx_sms_user ON pbx_sms(user_id, id);
    CREATE INDEX IF NOT EXISTS ix_pbx_sms_vault ON pbx_sms(is_vault_masked, vault_lead_id);

    CREATE TABLE IF NOT EXISTS pbx_blacklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL UNIQUE,
      reason TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    `,
  },
  {
    id: '004_crm_vault_and_workspace_tools',
    sql: `
    CREATE TABLE IF NOT EXISTS crm_vault_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vault_ref TEXT NOT NULL UNIQUE,
      lead_category TEXT NOT NULL DEFAULT 'Mortgage Borrower',
      phone_last4 TEXT NOT NULL DEFAULT '',
      client_name_enc TEXT NOT NULL DEFAULT '',
      phone_enc TEXT NOT NULL DEFAULT '',
      phone_hash TEXT NOT NULL DEFAULT '',
      secondary_phone_enc TEXT NOT NULL DEFAULT '',
      secondary_phone_hash TEXT NOT NULL DEFAULT '',
      email_enc TEXT NOT NULL DEFAULT '',
      email_hash TEXT NOT NULL DEFAULT '',
      private_details_enc TEXT NOT NULL DEFAULT '',
      community_area TEXT NOT NULL DEFAULT '',
      mortgage_purpose TEXT NOT NULL DEFAULT '',
      loan_band TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'Direct',
      advisor_brief TEXT NOT NULL DEFAULT '',
      share_mode TEXT NOT NULL DEFAULT 'masked',
      status TEXT NOT NULL DEFAULT 'In Vault',
      assigned_user_id INTEGER,
      assigned_by_user_id INTEGER,
      assigned_at TEXT,
      agent_notes TEXT NOT NULL DEFAULT '',
      last_contacted_at TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_cvl_assigned ON crm_vault_leads(assigned_user_id, deleted_at);
    CREATE INDEX IF NOT EXISTS ix_cvl_phone_hash ON crm_vault_leads(phone_hash);
    CREATE INDEX IF NOT EXISTS ix_cvl_email_hash ON crm_vault_leads(email_hash);

    CREATE TABLE IF NOT EXISTS crm_vault_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vault_lead_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_cvll_lead ON crm_vault_logs(vault_lead_id, id);

    CREATE TABLE IF NOT EXISTS crm_vault_remarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vault_lead_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      next_follow_up_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_cvlr_lead ON crm_vault_remarks(vault_lead_id, id);

    CREATE TABLE IF NOT EXISTS sticky_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL,
      owner_name TEXT,
      for_user_id INTEGER,
      broadcast INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT 'yellow',
      kind TEXT NOT NULL DEFAULT 'note',
      remind_at TEXT,
      repeat TEXT NOT NULL DEFAULT 'none',
      pinned INTEGER NOT NULL DEFAULT 0,
      done_by TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_sticky_notes_owner ON sticky_notes(owner_id, deleted_at);
    CREATE INDEX IF NOT EXISTS ix_sticky_notes_for ON sticky_notes(for_user_id, deleted_at);

    CREATE TABLE IF NOT EXISTS task_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'Call',
      outcome TEXT NOT NULL DEFAULT 'Reached — Moving Forward',
      stage TEXT NOT NULL DEFAULT 'In progress',
      note TEXT NOT NULL,
      next_action TEXT,
      next_followup_date TEXT,
      next_followup_time TEXT,
      contact_name TEXT,
      contact_phone TEXT,
      attachment_ids_json TEXT NOT NULL DEFAULT '[]',
      escalated INTEGER NOT NULL DEFAULT 0,
      reassigned_to_id INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_task_followups_task ON task_followups(task_id, id);
    CREATE INDEX IF NOT EXISTS ix_task_followups_next ON task_followups(next_followup_date);

    CREATE TABLE IF NOT EXISTS custom_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_key TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      section_key TEXT NOT NULL DEFAULT 'tools',
      visible_to TEXT NOT NULL DEFAULT 'staff',
      fields_json TEXT NOT NULL,
      created_by INTEGER,
      created_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_custom_lists_key ON custom_lists(list_key);

    CREATE TABLE IF NOT EXISTS custom_list_rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL,
      data_json TEXT NOT NULL,
      created_by INTEGER,
      created_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_by INTEGER,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_custom_list_rows_list ON custom_list_rows(list_id, deleted_at);

    CREATE TABLE IF NOT EXISTS user_ui_preferences (
      user_id INTEGER PRIMARY KEY,
      prefs_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS word_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      html_content TEXT NOT NULL DEFAULT '',
      rtl INTEGER NOT NULL DEFAULT 0,
      include_letterhead INTEGER NOT NULL DEFAULT 1,
      include_seal INTEGER NOT NULL DEFAULT 0,
      include_signature INTEGER NOT NULL DEFAULT 0,
      source_template_id INTEGER,
      linked_entity TEXT,
      linked_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_word_docs_user ON word_documents(user_id, deleted_at, updated_at);
    `,
  },
  {
    id: '005_dual_owner_privacy_and_approvals',
    sql: `
    CREATE TABLE IF NOT EXISTS privacy_fast_track_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_code TEXT NOT NULL UNIQUE,
      created_by_owner_id INTEGER NOT NULL,
      private_to_owner_id INTEGER,
      client_name TEXT NOT NULL,
      client_phone TEXT,
      client_email TEXT,
      property_label TEXT NOT NULL,
      community TEXT,
      developer_name TEXT,
      deal_type TEXT NOT NULL DEFAULT 'Residential Mortgage',
      deal_value_aed REAL NOT NULL DEFAULT 0,
      loan_amount_aed REAL NOT NULL DEFAULT 0,
      expected_cash_aed REAL NOT NULL DEFAULT 0,
      urgency TEXT NOT NULL DEFAULT 'IMMEDIATE_CASH',
      stage_12 TEXT NOT NULL DEFAULT '05_SUBMIT',
      target_cash_date TEXT,
      cash_status TEXT NOT NULL DEFAULT 'ARRANGING',
      status TEXT NOT NULL DEFAULT 'Active',
      notes TEXT,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_pft_jobs_owner ON privacy_fast_track_jobs(private_to_owner_id, status);

    CREATE TABLE IF NOT EXISTS privacy_fast_track_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER,
      created_by_owner_id INTEGER NOT NULL,
      private_to_owner_id INTEGER,
      invoice_no TEXT NOT NULL UNIQUE,
      client_name TEXT NOT NULL,
      client_trn TEXT,
      description TEXT NOT NULL,
      subtotal_aed REAL NOT NULL DEFAULT 0,
      vat_rate REAL NOT NULL DEFAULT 5,
      vat_aed REAL NOT NULL DEFAULT 0,
      total_aed REAL NOT NULL DEFAULT 0,
      corporate_iban TEXT NOT NULL DEFAULT '',
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'Issued',
      paid_at TEXT,
      notes TEXT,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_pft_inv_job ON privacy_fast_track_invoices(job_id, status);

    CREATE TABLE IF NOT EXISTS privacy_fast_track_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER,
      created_by_owner_id INTEGER NOT NULL,
      private_to_owner_id INTEGER,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'Executive Mandate',
      content_text TEXT NOT NULL DEFAULT '',
      storage_path TEXT NOT NULL DEFAULT '',
      sealed_by INTEGER,
      sealed_at TEXT,
      created_by INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_pft_docs_job ON privacy_fast_track_docs(job_id);

    CREATE TABLE IF NOT EXISTS owner_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      approval_kind TEXT NOT NULL,
      approval_mode TEXT NOT NULL DEFAULT '1_OF_2',
      requires_dual_owner INTEGER NOT NULL DEFAULT 0,
      reference_table TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      amount_aed REAL NOT NULL DEFAULT 0,
      requested_by INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      owner_1_id INTEGER,
      owner_1_at TEXT,
      owner_1_note TEXT DEFAULT '',
      owner_2_id INTEGER,
      owner_2_at TEXT,
      owner_2_note TEXT DEFAULT '',
      rejected_by INTEGER,
      rejected_at TEXT,
      rejection_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_owner_app_status ON owner_approvals(status, requires_dual_owner, created_at);
    CREATE INDEX IF NOT EXISTS ix_owner_app_ref ON owner_approvals(reference_table, reference_id);

    CREATE TABLE IF NOT EXISTS document_seal_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_user_id INTEGER NOT NULL,
      requester_name TEXT NOT NULL,
      requester_email TEXT NOT NULL,
      requester_role TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_entity TEXT,
      source_id INTEGER,
      document_title TEXT NOT NULL,
      recipient_name TEXT,
      reason TEXT NOT NULL,
      content_hash TEXT,
      include_seal INTEGER NOT NULL DEFAULT 1,
      include_signature INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Pending',
      decided_by_user_id INTEGER,
      decided_by_name TEXT,
      decision_note TEXT,
      decided_at TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_seal_app_req ON document_seal_approvals(requester_user_id, status, created_at);
    CREATE INDEX IF NOT EXISTS ix_seal_app_status ON document_seal_approvals(status, created_at);

    CREATE TABLE IF NOT EXISTS closing_forensic_dossiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dossier_no TEXT NOT NULL UNIQUE,
      track TEXT NOT NULL DEFAULT 'Secondary Mortgage',
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'In Progress',
      mortgage_case_id INTEGER,
      bank_id INTEGER,
      advisor_id INTEGER,
      advisor_name TEXT,
      community TEXT,
      building_or_project TEXT,
      unit_no TEXT,
      client_name TEXT NOT NULL,
      client_phone TEXT,
      client_email TEXT,
      client_passport_eid TEXT,
      property_price_aed REAL DEFAULT 0,
      loan_amount_aed REAL DEFAULT 0,
      dld_fee_aed REAL DEFAULT 0,
      dsa_commission_aed REAL DEFAULT 0,
      vat_aed REAL DEFAULT 0,
      payment_mode TEXT DEFAULT 'Bank Manager Cheque',
      bank_fol_ref TEXT,
      noc_ref TEXT,
      trustee_date TEXT,
      stages_json TEXT,
      notes TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_cfd_track ON closing_forensic_dossiers(track, status);

    CREATE TABLE IF NOT EXISTS closing_cheque_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dossier_id INTEGER NOT NULL,
      cheque_no TEXT,
      bank_name TEXT,
      payee_name TEXT,
      payer_name TEXT,
      purpose TEXT NOT NULL DEFAULT 'Bank Disbursal Cheque',
      payment_method TEXT NOT NULL DEFAULT 'Manager Cheque',
      amount_aed REAL NOT NULL DEFAULT 0,
      cheque_date TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      cleared_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_ccl_dossier ON closing_cheque_ledger(dossier_id, cheque_date);

    CREATE TABLE IF NOT EXISTS forensic_field_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_no TEXT NOT NULL UNIQUE,
      report_type TEXT NOT NULL DEFAULT 'Bank / Client Meeting',
      submitted_by_user_id INTEGER NOT NULL,
      submitted_by_name TEXT,
      employee_id INTEGER,
      field_session_id INTEGER,
      mortgage_case_id INTEGER,
      visit_date TEXT NOT NULL,
      community TEXT,
      building_or_project TEXT,
      gps_lat TEXT,
      gps_lng TEXT,
      gps_accuracy_m REAL,
      gps_address_label TEXT,
      verification_status TEXT NOT NULL DEFAULT 'Pending Verification',
      verified_by_user_id INTEGER,
      verified_by_name TEXT,
      verified_at TEXT,
      verification_notes TEXT,
      met_person_name TEXT,
      met_person_role TEXT,
      met_person_phone TEXT,
      met_person_email TEXT,
      loan_amount_aed REAL DEFAULT 0,
      outcome TEXT NOT NULL DEFAULT 'Follow-Up Pending',
      next_action_date TEXT,
      photos_json TEXT,
      forensic_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_ffr_submitter ON forensic_field_reports(submitted_by_user_id, visit_date);

    CREATE TABLE IF NOT EXISTS owner_commission_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_no TEXT NOT NULL UNIQUE,
      entry_type TEXT NOT NULL DEFAULT 'DSA Commission',
      advisor_id INTEGER,
      employee_id INTEGER,
      advisor_name TEXT NOT NULL,
      deal_ref TEXT,
      bank_name TEXT,
      track TEXT DEFAULT 'Residential Mortgage',
      gross_amount_aed REAL DEFAULT 0,
      split_pct REAL DEFAULT 50,
      net_amount_aed REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending',
      payment_mode TEXT NOT NULL DEFAULT 'Corporate Bank Transfer',
      payment_reference TEXT,
      entry_date TEXT NOT NULL,
      settled_date TEXT,
      expense_category TEXT,
      is_third_party INTEGER NOT NULL DEFAULT 0,
      partner_agency_name TEXT,
      partner_iban TEXT,
      notes TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_oce_advisor ON owner_commission_expenses(entry_type, status, advisor_name);
    `,
  },
  {
    id: '006_case_logins_rates_desk_academy_ai',
    sql: `
    CREATE TABLE IF NOT EXISTS case_logins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ref_id TEXT NOT NULL UNIQUE,
      created_by_user_id INTEGER NOT NULL,
      created_by_name TEXT NOT NULL,
      created_by_role TEXT NOT NULL,
      team_manager_user_id INTEGER,
      operations_manager_id INTEGER,
      created_date_dubai TEXT NOT NULL,
      source_lead_id INTEGER,
      lead_channel TEXT NOT NULL DEFAULT 'Direct',
      partner_ref TEXT,
      pipeline_stage TEXT NOT NULL DEFAULT '04_COLLECT_PAPERS',
      corporate_stage TEXT NOT NULL DEFAULT 'CASE_LOGIN_OPENED',
      property_details_json TEXT NOT NULL DEFAULT '{}',
      main_applicant_json TEXT NOT NULL,
      co_borrower_json TEXT,
      stage_history_json TEXT NOT NULL DEFAULT '[]',
      information_sheet_json TEXT,
      ops_handoff_json TEXT,
      bank_logins_json TEXT NOT NULL DEFAULT '[]',
      bank_mail_thread_json TEXT NOT NULL DEFAULT '[]',
      bank_doc_requests_json TEXT NOT NULL DEFAULT '[]',
      handoff_alerts_json TEXT NOT NULL DEFAULT '[]',
      portal_temp_password_hash TEXT NOT NULL,
      portal_password_hash TEXT,
      portal_enabled INTEGER NOT NULL DEFAULT 1,
      portal_activated INTEGER NOT NULL DEFAULT 0,
      portal_activated_at TEXT,
      portal_last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_case_logins_creator ON case_logins(created_by_user_id, created_date_dubai);
    CREATE INDEX IF NOT EXISTS ix_case_logins_stage ON case_logins(pipeline_stage, created_date_dubai);
    CREATE INDEX IF NOT EXISTS ix_case_logins_tm ON case_logins(team_manager_user_id);

    CREATE TABLE IF NOT EXISTS case_login_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_login_id INTEGER NOT NULL,
      doc_key TEXT,
      owner_role TEXT NOT NULL,
      category TEXT NOT NULL,
      doc_name TEXT NOT NULL,
      mandatory INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending',
      file_name TEXT,
      file_size_bytes INTEGER,
      mime_type TEXT,
      storage_path TEXT,
      uploaded_by TEXT,
      uploaded_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_cl_docs_case ON case_login_documents(case_login_id, owner_role);

    CREATE TABLE IF NOT EXISTS case_login_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_login_id INTEGER NOT NULL,
      author_type TEXT NOT NULL,
      author_user_id INTEGER,
      author_name TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_cl_notes_case ON case_login_notes(case_login_id, id);

    CREATE TABLE IF NOT EXISTS advisor_desk_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      purpose TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open',
      contact_name TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      community TEXT NOT NULL DEFAULT '',
      project TEXT NOT NULL DEFAULT '',
      bank_name TEXT NOT NULL DEFAULT '',
      property_value_aed REAL,
      loan_amount_aed REAL,
      ltv_pct REAL,
      scheduled_at TEXT,
      context TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      next_step TEXT NOT NULL DEFAULT '',
      next_step_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_ade_user ON advisor_desk_entries(user_id, kind, deleted_at);
    CREATE INDEX IF NOT EXISTS ix_ade_created ON advisor_desk_entries(created_at);

    CREATE TABLE IF NOT EXISTS eibor_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_id TEXT NOT NULL UNIQUE,
      as_of_date TEXT NOT NULL,
      overnight REAL,
      one_week REAL,
      one_month REAL,
      three_month REAL NOT NULL,
      six_month REAL,
      one_year REAL,
      source TEXT NOT NULL DEFAULT 'CBUAE',
      raw_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_eibor_date ON eibor_snapshots(as_of_date, id);

    CREATE TABLE IF NOT EXISTS rate_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_code TEXT NOT NULL UNIQUE,
      bank_code TEXT NOT NULL,
      loan_profile TEXT NOT NULL,
      proposed_rate_pct REAL NOT NULL,
      proposed_revert_margin_pct REAL,
      source TEXT NOT NULL DEFAULT 'Sheet Sync',
      status TEXT NOT NULL DEFAULT 'Pending Owner Approval',
      submitted_by INTEGER,
      decided_by INTEGER,
      decided_at TEXT,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_rate_drafts_status ON rate_drafts(status, bank_code);

    CREATE TABLE IF NOT EXISTS academy_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      course_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      quiz_score INTEGER,
      completed_at TEXT NOT NULL,
      UNIQUE (user_id, lesson_id)
    );
    CREATE INDEX IF NOT EXISTS ix_academy_user ON academy_progress(user_id, course_id);

    CREATE TABLE IF NOT EXISTS ai_provider_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      provider_key TEXT NOT NULL,
      base_url TEXT NOT NULL DEFAULT '',
      api_key_enc TEXT NOT NULL DEFAULT '',
      model_id TEXT NOT NULL,
      lanes_json TEXT NOT NULL DEFAULT '["general"]',
      tier TEXT NOT NULL DEFAULT 'free',
      priority INTEGER NOT NULL DEFAULT 100,
      zero_retention INTEGER NOT NULL DEFAULT 0,
      rpm_limit INTEGER NOT NULL DEFAULT 30,
      rpd_limit INTEGER NOT NULL DEFAULT 1000,
      enabled INTEGER NOT NULL DEFAULT 1,
      cooldown_until TEXT,
      last_error TEXT,
      last_ok_at TEXT,
      req_today INTEGER NOT NULL DEFAULT 0,
      tokens_today INTEGER NOT NULL DEFAULT 0,
      stats_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_ai_routes_enabled ON ai_provider_routes(enabled, priority);

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT 'New chat',
      mode TEXT NOT NULL DEFAULT 'general',
      pinned INTEGER NOT NULL DEFAULT 0,
      confidential INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_ai_conv_user ON ai_conversations(user_id, updated_at);

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model_used TEXT,
      provider_used TEXT,
      tokens INTEGER NOT NULL DEFAULT 0,
      pii_redacted INTEGER NOT NULL DEFAULT 0,
      attachments_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_ai_msg_conv ON ai_messages(conversation_id, id);
    CREATE INDEX IF NOT EXISTS ix_ai_msg_user ON ai_messages(user_id, created_at);

    CREATE TABLE IF NOT EXISTS ai_usage_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      usage_date TEXT NOT NULL,
      req_count INTEGER NOT NULL DEFAULT 0,
      token_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, usage_date)
    );

    CREATE TABLE IF NOT EXISTS sip_extensions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      extension_no TEXT NOT NULL UNIQUE,
      sip_username TEXT NOT NULL,
      sip_password_enc TEXT NOT NULL DEFAULT '',
      display_name TEXT,
      allow_direct_dial INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sip_vault_call_tokens (
      token_hash TEXT PRIMARY KEY,
      vault_lead_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      target_phone_enc TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_sip_vct_user ON sip_vault_call_tokens(user_id, expires_at);

    CREATE TABLE IF NOT EXISTS sip_ws_sessions (
      jti TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      extension_no TEXT NOT NULL,
      sip_username TEXT NOT NULL,
      session_hash TEXT,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_sip_ws_user ON sip_ws_sessions(user_id, expires_at);
    CREATE INDEX IF NOT EXISTS ix_sip_ws_sess ON sip_ws_sessions(session_hash);
    `,
  },
  {
    id: '007_ecs_multitask_state',
    sql: `
    CREATE TABLE IF NOT EXISTS app_rate_limits (
      key TEXT PRIMARY KEY,
      hits INTEGER NOT NULL DEFAULT 0,
      window_start INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_rate_limits_exp ON app_rate_limits(expires_at);

    CREATE TABLE IF NOT EXISTS live_ack_tokens (
      user_id INTEGER NOT NULL,
      event_id TEXT NOT NULL,
      device_token TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      PRIMARY KEY (user_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS ix_live_ack_exp ON live_ack_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS scheduled_runs (
      job TEXT NOT NULL,
      run_date TEXT NOT NULL,
      ran_at TEXT NOT NULL,
      PRIMARY KEY (job, run_date)
    );
    `,
  },
  {
    id: '008_wave4_meetings_and_routing',
    sql: `
    CREATE TABLE IF NOT EXISTS team_meetings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      scheduled_at TEXT,
      permanent_ref TEXT,
      participants_json TEXT NOT NULL DEFAULT '[]',
      external_provider TEXT,
      external_url TEXT,
      notes TEXT,
      created_by INTEGER NOT NULL,
      created_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_team_meetings_code ON team_meetings(room_code);
    CREATE INDEX IF NOT EXISTS ix_team_meetings_ref ON team_meetings(permanent_ref);

    CREATE TABLE IF NOT EXISTS meeting_signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_code TEXT NOT NULL,
      sender_id INTEGER NOT NULL,
      sender_name TEXT,
      signal_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_meeting_signals_room ON meeting_signals(room_code, id);

    CREATE TABLE IF NOT EXISTS lead_routing_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      strategy TEXT NOT NULL DEFAULT 'round_robin',
      area_filter TEXT,
      min_loan_aed INTEGER NOT NULL DEFAULT 0,
      max_loan_aed INTEGER NOT NULL DEFAULT 0,
      assigned_user_id INTEGER,
      assigned_user_name TEXT,
      priority INTEGER NOT NULL DEFAULT 10,
      active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_lead_routing_active ON lead_routing_rules(active, priority);
    `,
  },
  {
    id: '023_social_media_hub',
    sql: `
    CREATE TABLE IF NOT EXISTS social_campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      hashtags TEXT NOT NULL DEFAULT '',
      platforms_json TEXT NOT NULL DEFAULT '[]',
      media_url TEXT,
      media_name TEXT,
      media_mime TEXT,
      due_date TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'active',
      created_by INTEGER,
      created_by_name TEXT,
      custom TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER,
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_social_campaigns_status ON social_campaigns(status, id);

    CREATE TABLE IF NOT EXISTS social_staff_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      platform TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      post_url TEXT,
      proof_file_url TEXT,
      notes TEXT NOT NULL DEFAULT '',
      posted_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(campaign_id, user_id, platform)
    );
    CREATE INDEX IF NOT EXISTS ix_social_posts_campaign ON social_staff_posts(campaign_id, status);
    CREATE INDEX IF NOT EXISTS ix_social_posts_user ON social_staff_posts(user_id, campaign_id);

    CREATE TABLE IF NOT EXISTS social_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      content_type TEXT NOT NULL DEFAULT 'video',
      target_platforms_json TEXT NOT NULL DEFAULT '[]',
      caption_idea TEXT NOT NULL DEFAULT '',
      media_url TEXT,
      media_name TEXT,
      media_mime TEXT,
      media_size_bytes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'submitted',
      reviewer_notes TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER,
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_social_submissions_user ON social_submissions(user_id, id);
    CREATE INDEX IF NOT EXISTS ix_social_submissions_status ON social_submissions(status, id);
    `,
  },
  {
    id: '024_company_staff_vault',
    sql: `
    CREATE TABLE IF NOT EXISTS company_staff_vault_docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope TEXT NOT NULL DEFAULT 'company',
      staff_user_id INTEGER,
      staff_name TEXT NOT NULL DEFAULT '',
      doc_key TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      doc_number TEXT NOT NULL DEFAULT '',
      issuing_authority TEXT NOT NULL DEFAULT '',
      issue_date TEXT,
      expiry_date TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      file_url TEXT,
      file_name TEXT,
      file_mime TEXT,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      verified_by INTEGER,
      verified_at TEXT,
      uploaded_by INTEGER,
      uploaded_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_csvd_scope_key ON company_staff_vault_docs(scope, staff_user_id, doc_key);
    CREATE INDEX IF NOT EXISTS ix_csvd_expiry ON company_staff_vault_docs(expiry_date, status);
    CREATE INDEX IF NOT EXISTS ix_csvd_staff ON company_staff_vault_docs(staff_user_id, id);
    `,
  },
  {
    // Daily work (what each person did, by kind, on the day) and the next-day plan it is checked against.
    // A plan item turns Done only when a daily work entry is logged against it; one left open after its date is "not done".
    id: '025_daily_work_and_day_plans',
    sql: `
    CREATE TABLE IF NOT EXISTS daily_work_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      work_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      case_ref TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      plan_item_id INTEGER,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_dwe_user_date ON daily_work_entries(user_id, work_date);
    CREATE INDEX IF NOT EXISTS ix_dwe_date ON daily_work_entries(work_date);

    CREATE TABLE IF NOT EXISTS daily_plan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      plan_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      case_ref TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Planned',
      done_entry_id INTEGER,
      done_at TEXT,
      miss_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_dpi_user_date ON daily_plan_items(user_id, plan_date);
    CREATE INDEX IF NOT EXISTS ix_dpi_date ON daily_plan_items(plan_date, status);
    `,
  },
  {
    // Bank statements read for a mortgage case (CTO and average balance) and the bank application form library.
    id: '026_statement_cto_and_bank_forms',
    sql: `
    CREATE TABLE IF NOT EXISTS statement_analyses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL,
      attachment_id INTEGER,
      file_name TEXT NOT NULL DEFAULT '',
      bank_name TEXT NOT NULL DEFAULT '',
      account_hint TEXT NOT NULL DEFAULT '',
      extract_method TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'AED',
      opening_balance REAL,
      raw_text TEXT NOT NULL DEFAULT '',
      transactions_json TEXT NOT NULL DEFAULT '[]',
      summary_json TEXT NOT NULL DEFAULT '{}',
      warnings_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_stmt_case ON statement_analyses(case_id, id);

    CREATE TABLE IF NOT EXISTS bank_forms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_code TEXT NOT NULL,
      bank_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      form_type TEXT NOT NULL DEFAULT 'application',
      source_url TEXT NOT NULL DEFAULT '',
      stored_name TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT 'application/pdf',
      size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 0,
      check_status TEXT NOT NULL DEFAULT 'pending',
      check_note TEXT NOT NULL DEFAULT '',
      last_checked_at TEXT,
      last_changed_at TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_bank_forms_bank ON bank_forms(bank_code, id);

    CREATE TABLE IF NOT EXISTS bank_form_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      form_id INTEGER NOT NULL,
      version INTEGER NOT NULL,
      stored_name TEXT NOT NULL,
      file_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT 'application/pdf',
      size INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'web',
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_bank_form_versions ON bank_form_versions(form_id, version);
    `,
  },
  {
    // Weekday duty hours moved from 09:00–18:00 to 09:30–18:30. Admin › Settings saves every field it shows, so an
    // office that ever pressed Save there stored the old defaults, which would keep overriding the new ones. Only that
    // exact pair moves; any other saved hours stay as they are. (The sub-select sees the rows as they were before the update.)
    id: '027_weekday_duty_hours_0930_1830',
    sql: `
    UPDATE settings
       SET value = CASE key WHEN 'duty_mon_fri_start' THEN '"09:30"' ELSE '"18:30"' END
     WHERE key IN ('duty_mon_fri_start', 'duty_mon_fri_end')
       AND 2 = (SELECT COUNT(*) FROM settings s2
                 WHERE (s2.key = 'duty_mon_fri_start' AND s2.value = '"09:00"')
                    OR (s2.key = 'duty_mon_fri_end' AND s2.value = '"18:00"'));
    `,
  },
  {
    // CTO: the dates each statement covers (printed, assumed or corrected), so part months are left out of the
    // averages; and the client's figures the analyst corrected for a case's statement check, kept per case.
    id: '028_statement_period_and_case_inputs',
    sql: `
    ALTER TABLE statement_analyses ADD COLUMN period_from TEXT;
    ALTER TABLE statement_analyses ADD COLUMN period_to TEXT;
    ALTER TABLE statement_analyses ADD COLUMN period_source TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS statement_case_inputs (
      case_id INTEGER PRIMARY KEY,
      inputs_json TEXT NOT NULL DEFAULT '{}',
      updated_by INTEGER,
      updated_at TEXT NOT NULL
    );
    `,
  },
  {
    // Files of any size sent in pieces, statements read in the background in any language, and the calling lists.
    id: '029_uploads_statement_reading_calling_lists',
    sql: `
    CREATE TABLE IF NOT EXISTS uploads (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      purpose TEXT NOT NULL,
      target_json TEXT NOT NULL DEFAULT '{}',
      file_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL,
      chunk_size INTEGER NOT NULL,
      chunk_count INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS upload_chunks (
      upload_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      size INTEGER NOT NULL,
      stored_name TEXT NOT NULL,
      PRIMARY KEY (upload_id, idx)
    );

    ALTER TABLE statement_analyses ADD COLUMN status TEXT NOT NULL DEFAULT 'ready';
    ALTER TABLE statement_analyses ADD COLUMN progress TEXT NOT NULL DEFAULT '';
    ALTER TABLE statement_analyses ADD COLUMN heartbeat_at TEXT;
    ALTER TABLE statement_analyses ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE statement_analyses ADD COLUMN language TEXT NOT NULL DEFAULT 'en';
    ALTER TABLE statement_analyses ADD COLUMN language_chosen INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE statement_analyses ADD COLUMN page_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE statement_analyses ADD COLUMN ocr_confidence INTEGER;
    ALTER TABLE statement_analyses ADD COLUMN verified INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE statement_analyses ADD COLUMN checkable INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE statement_analyses ADD COLUMN fx_rate REAL;
    ALTER TABLE statement_analyses ADD COLUMN translated_by TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS calling_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      stored_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      progress TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      heartbeat_at TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      columns_json TEXT NOT NULL DEFAULT '[]',
      mapping_json TEXT NOT NULL DEFAULT '{}',
      total_rows INTEGER NOT NULL DEFAULT 0,
      imported INTEGER NOT NULL DEFAULT 0,
      duplicates INTEGER NOT NULL DEFAULT 0,
      invalid INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_by_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS calling_list_rejects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL,
      row_no INTEGER NOT NULL,
      reason TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      source_json TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS ix_calling_rejects_list ON calling_list_rejects(list_id, row_no);
    CREATE TABLE IF NOT EXISTS cold_call_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cold_call_id INTEGER NOT NULL,
      list_id INTEGER,
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      callback_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_call_reports_call ON cold_call_reports(cold_call_id, id);
    CREATE INDEX IF NOT EXISTS ix_call_reports_list ON cold_call_reports(list_id, user_id);
    `,
  },
  {
    // One inbox for everyone who writes to us from outside, activity reports to the Owners, and claims between staff.
    id: '030_enquiry_inbox_activity_reports_staff_claims',
    sql: `
    CREATE TABLE IF NOT EXISTS enquiry_threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_key TEXT NOT NULL,
      source TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      contact_phone TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      page TEXT NOT NULL DEFAULT '',
      locale TEXT NOT NULL DEFAULT '',
      lead_id INTEGER,
      case_login_id INTEGER,
      partner_id INTEGER,
      status TEXT NOT NULL DEFAULT 'New',
      assigned_to INTEGER,
      assigned_name TEXT NOT NULL DEFAULT '',
      last_message TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL,
      last_from TEXT NOT NULL DEFAULT 'in',
      waiting_since TEXT,
      reminders INTEGER NOT NULL DEFAULT 0,
      first_reply_at TEXT,
      first_reply_by TEXT NOT NULL DEFAULT '',
      closed_at TEXT,
      closed_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_enquiry_threads_key ON enquiry_threads(thread_key);
    CREATE INDEX IF NOT EXISTS ix_enquiry_threads_last ON enquiry_threads(last_message_at);
    CREATE INDEX IF NOT EXISTS ix_enquiry_threads_waiting ON enquiry_threads(waiting_since);
    CREATE INDEX IF NOT EXISTS ix_enquiry_threads_lead ON enquiry_threads(lead_id);

    CREATE TABLE IF NOT EXISTS enquiry_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id INTEGER NOT NULL,
      direction TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      author_id INTEGER,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_enquiry_messages_thread ON enquiry_messages(thread_id, id);

    CREATE TABLE IF NOT EXISTS staff_activity_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      reported_by INTEGER NOT NULL,
      reported_by_name TEXT NOT NULL DEFAULT '',
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      concern TEXT NOT NULL,
      details TEXT NOT NULL,
      snapshot_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'Sent to Owners',
      decision TEXT NOT NULL DEFAULT '',
      decision_note TEXT NOT NULL DEFAULT '',
      decided_by INTEGER,
      decided_by_name TEXT NOT NULL DEFAULT '',
      decided_at TEXT,
      warning_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_staff_activity_reports_user ON staff_activity_reports(user_id);
    CREATE INDEX IF NOT EXISTS ix_staff_activity_reports_by ON staff_activity_reports(reported_by);

    CREATE TABLE IF NOT EXISTS staff_activity_report_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_staff_activity_report_notes ON staff_activity_report_notes(report_id, id);

    CREATE TABLE IF NOT EXISTS staff_claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_user_id INTEGER NOT NULL,
      to_user_id INTEGER NOT NULL,
      claim_date TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Waiting',
      reply TEXT NOT NULL DEFAULT '',
      decided_at TEXT,
      settled_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_staff_claims_from ON staff_claims(from_user_id);
    CREATE INDEX IF NOT EXISTS ix_staff_claims_to ON staff_claims(to_user_id);
    ALTER TABLE daily_work_entries ADD COLUMN qty INTEGER NOT NULL DEFAULT 1;
    CREATE INDEX IF NOT EXISTS ix_login_events_user_at ON login_events(user_id, at);
    CREATE INDEX IF NOT EXISTS ix_audit_user_at ON audit_log(user_id, at);
  `,
  },
  {
    id: '031_staff_questions',
    sql: `
    CREATE TABLE IF NOT EXISTS staff_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL DEFAULT '',
      asked_by INTEGER NOT NULL,
      asked_by_name TEXT NOT NULL DEFAULT '',
      about TEXT NOT NULL DEFAULT 'General',
      subject TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Waiting',
      reminded_on TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_staff_questions_user ON staff_questions(user_id, status);
    CREATE INDEX IF NOT EXISTS ix_staff_questions_by ON staff_questions(asked_by, status);

    CREATE TABLE IF NOT EXISTS staff_question_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_staff_question_messages ON staff_question_messages(question_id, id);
  `,
  },
  {
    // A card added for somebody without an account was filed under the account of whoever added it.
    id: '032_cards_without_account',
    needs: 'digital_cards',
    sql: `
    UPDATE digital_cards SET user_id = NULL
    WHERE user_id = created_by
      AND lower(COALESCE(email, '')) <> COALESCE((SELECT lower(u.email) FROM users u WHERE u.id = digital_cards.user_id), '')
      AND lower(COALESCE(full_name, '')) <> COALESCE((SELECT lower(u.name) FROM users u WHERE u.id = digital_cards.user_id), '');
  `,
  },
  {
    // A group for one case: its people and their updates. Its follow-ups are tasks linked to the group.
    id: '033_case_groups',
    sql: `
    CREATE TABLE IF NOT EXISTS case_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      case_ref TEXT NOT NULL DEFAULT '',
      leader_id INTEGER NOT NULL,
      created_by INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ux_case_groups_open ON case_groups(case_ref) WHERE status = 'Open' AND case_ref <> '';

    CREATE TABLE IF NOT EXISTS case_group_members (
      group_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      last_read_id INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS ix_case_group_members_user ON case_group_members(user_id);

    CREATE TABLE IF NOT EXISTS case_group_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'update',
      author_id INTEGER,
      author_name TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_case_group_updates ON case_group_updates(group_id, id);

    CREATE TABLE IF NOT EXISTS case_group_seen (
      group_id INTEGER NOT NULL,
      event_key TEXT NOT NULL,
      PRIMARY KEY (group_id, event_key)
    );
  `,
  },
  {
    id: '034_amortization_sheets',
    sql: `
    CREATE TABLE IF NOT EXISTS amortization_sheets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_amortization_sheets_user ON amortization_sheets(user_id, deleted_at, updated_at);
    `,
  },
  {
    // Work the system writes by itself, and what is left moved to the next plan. The key names the record a line
    // comes from, so it is written once however often it is looked at, and not again after the person removed it.
    id: '035_automatic_day_work_and_plan',
    sql: `
    ALTER TABLE daily_work_entries ADD COLUMN source_key TEXT NOT NULL DEFAULT '';
    ALTER TABLE daily_plan_items ADD COLUMN source_key TEXT NOT NULL DEFAULT '';
    CREATE UNIQUE INDEX IF NOT EXISTS ux_dwe_source ON daily_work_entries(user_id, source_key) WHERE source_key <> '';
    CREATE UNIQUE INDEX IF NOT EXISTS ux_dpi_source ON daily_plan_items(user_id, source_key) WHERE source_key <> '';
    CREATE INDEX IF NOT EXISTS ix_call_reports_user ON cold_call_reports(user_id, created_at);
  `,
  },
  {
    // The live photo of a check-in or of an arrival at a visit. A photo counts once: its fingerprint is unique.
    id: '036_check_in_photos',
    sql: `
    CREATE TABLE IF NOT EXISTS checkin_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      event_id INTEGER,
      visit_id INTEGER,
      stored_name TEXT NOT NULL,
      sha256 TEXT NOT NULL UNIQUE,
      look TEXT NOT NULL DEFAULT '',
      sign TEXT NOT NULL DEFAULT '',
      taken_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_checkin_photos_event ON checkin_photos(event_id);
    CREATE INDEX IF NOT EXISTS ix_checkin_photos_visit ON checkin_photos(visit_id);
    CREATE INDEX IF NOT EXISTS ix_checkin_photos_user ON checkin_photos(user_id, id);
    CREATE INDEX IF NOT EXISTS ix_staff_devices_device ON staff_devices(device_id);
  `,
  },
  {
    // A person's own changes to a card, badge, banner, post or signature. The owner is 'card:5' or 'partner:3'.
    // `draft` is a picture that was uploaded in the editor and not saved yet.
    id: '037_card_designs',
    sql: `
    CREATE TABLE IF NOT EXISTS card_designs (
      owner TEXT NOT NULL,
      design TEXT NOT NULL,
      edits TEXT NOT NULL DEFAULT '{}',
      draft TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      updated_by INTEGER,
      PRIMARY KEY (owner, design)
    );
  `,
  },
  {
    // A number to reach in a plan, such as 40 calls. 0 is one single thing to do.
    id: '038_numbers_in_the_plan',
    sql: `ALTER TABLE daily_plan_items ADD COLUMN qty INTEGER NOT NULL DEFAULT 0;`,
  },
]

/** Translate SQLite-dialect DDL to PostgreSQL-compatible DDL. */
export const translateDdlForPg = (sql: string) =>
  sql
    .replace(/INTEGER PRIMARY KEY AUTOINCREMENT/g, 'BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY')
    .replace(/\bINTEGER\b/g, 'BIGINT')
    .replace(/\bREAL\b/g, 'DOUBLE PRECISION')

export const ddl = (sql: string, pg = onPg()) => (pg ? translateDdlForPg(sql) : sql)

const PG_COMPAT = `CREATE OR REPLACE FUNCTION round(double precision, integer) RETURNS double precision LANGUAGE sql IMMUTABLE AS 'SELECT round($1::numeric, $2)::double precision'`

const colType = (f: FieldDef): string => {
  switch (f.type) {
    case 'int':
    case 'ref':
    case 'bool':
    case 'money':
      return onPg() ? 'BIGINT' : 'INTEGER'
    case 'number':
    case 'percent':
      return onPg() ? 'DOUBLE PRECISION' : 'REAL'
    default:
      return 'TEXT'
  }
}

const storedFields = (def: EntityDef) => def.fields.filter(f => !f.virtual)

const entitySchemaSignature = () => {
  const raw = ENTITY_LIST.map(def => {
    const flds = storedFields(def)
      .map(
        f =>
          `${f.name}:${colType(f)}:${f.unique ? 'u' : ''}:${f.type === 'ref' || f.name === def.statusField || f.search || (f.type === 'date' && f.list) ? 'i' : ''}`,
      )
      .join(',')
    return `${def.key}(${flds})`
  }).join(';')
  return 'entity_ddl_' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16)
}

function ensureAuditLogImmutability() {
  if (onPg()) {
    db.exec(`
      CREATE OR REPLACE FUNCTION bw_audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'audit_log is immutable';
      END $$;
      DROP TRIGGER IF EXISTS tr_audit_log_immutable ON audit_log;
      CREATE TRIGGER tr_audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION bw_audit_log_immutable();
    `)
    return
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS tr_audit_log_no_update
      BEFORE UPDATE ON audit_log
      BEGIN SELECT RAISE(ABORT, 'audit_log is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS tr_audit_log_no_delete
      BEFORE DELETE ON audit_log
      BEGIN SELECT RAISE(ABORT, 'audit_log is immutable'); END;
  `)
}

export function syncSchema() {
  if (onPg()) db.exec(PG_COMPAT)
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)`)
  const done = new Set(q.all<{ id: string }>('SELECT id FROM schema_migrations').map(r => r.id))
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue
    tx(() => {
      if (!m.needs || tableExists(m.needs)) db.exec(ddl(m.sql))
      q.run('INSERT INTO schema_migrations(id, applied_at) VALUES (?, ?)', m.id, nowIso())
    })
  }
  tx(() => ensureAuditLogImmutability())
  const sig = entitySchemaSignature()
  if (onPg() && done.has(sig) && tableExists('users') && tableExists('banks') && tableExists('mortgage_cases')) {
    tx(() => ensureRuntimeColumns())
    return
  }
  tx(() => {
    if (onPg()) {
      const existingCols = new Map<string, Set<string>>()
      for (const r of q.all<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`,
      )) {
        let s = existingCols.get(r.table_name)
        if (!s) {
          s = new Set()
          existingCols.set(r.table_name, s)
        }
        s.add(r.column_name)
      }
      const stmts: string[] = []
      for (const def of ENTITY_LIST) {
        const t = def.key
        const fields = storedFields(def)
        const have = existingCols.get(t)
        if (!have) {
          const cols = fields.map(f => `${qi(f.name)} ${colType(f)}`)
          stmts.push(`CREATE TABLE ${qi(t)} (
            id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
            ${cols.join(',\n            ')}${cols.length ? ',' : ''}
            custom TEXT,
            version BIGINT NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by BIGINT, updated_by BIGINT, deleted_at TEXT
          )`)
        } else {
          for (const f of fields) {
            if (!have.has(f.name)) stmts.push(`ALTER TABLE ${qi(t)} ADD COLUMN ${qi(f.name)} ${colType(f)}`)
          }
        }
        for (const f of fields) {
          if (f.unique) {
            const nonEmpty = colType(f) === 'TEXT' ? ` AND ${qi(f.name)} <> ''` : ''
            stmts.push(
              `CREATE UNIQUE INDEX IF NOT EXISTS ${qi(`ux_${t}_${f.name}`)} ON ${qi(t)}(${qi(f.name)}) WHERE deleted_at IS NULL AND ${qi(f.name)} IS NOT NULL${nonEmpty}`,
            )
          } else if (f.type === 'ref' || f.name === def.statusField || f.search || (f.type === 'date' && f.list)) {
            stmts.push(`CREATE INDEX IF NOT EXISTS ${qi(`ix_${t}_${f.name}`)} ON ${qi(t)}(${qi(f.name)})`)
          }
        }
        stmts.push(`CREATE INDEX IF NOT EXISTS ${qi(`ix_${t}_deleted`)} ON ${qi(t)}(deleted_at)`)
      }
      stmts.push(`CREATE INDEX IF NOT EXISTS ix_attachments_link ON attachments(link_entity, link_id)`)
      stmts.push(`CREATE INDEX IF NOT EXISTS ix_activities_link ON activities(link_entity, link_id)`)
      stmts.push(`CREATE INDEX IF NOT EXISTS ix_tasks_link ON tasks(link_entity, link_id)`)
      stmts.push(`CREATE INDEX IF NOT EXISTS ix_api_keys_hash ON api_keys(key_hash)`)
      stmts.push(`CREATE INDEX IF NOT EXISTS ix_comp_exc_link ON compliance_exceptions(link_entity, link_id)`)
      if (stmts.length) db.exec(stmts.join(';\n'))
      q.run(
        'INSERT INTO schema_migrations(id, applied_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET applied_at = excluded.applied_at',
        sig,
        nowIso(),
      )
      return
    }
    for (const def of ENTITY_LIST) syncEntity(def)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_attachments_link ON attachments(link_entity, link_id)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_activities_link ON activities(link_entity, link_id)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_tasks_link ON tasks(link_entity, link_id)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_api_keys_hash ON api_keys(key_hash)`)
    if (tableExists('compliance_exceptions')) {
      db.exec(`CREATE INDEX IF NOT EXISTS ix_comp_exc_link ON compliance_exceptions(link_entity, link_id)`)
    }
    q.run(
      'INSERT INTO schema_migrations(id, applied_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET applied_at = excluded.applied_at',
      sig,
      nowIso(),
    )
  })
  tx(() => ensureRuntimeColumns())
}

function ensureColumn(table: string, column: string, sqlDef: string) {
  if (!tableExists(table)) return
  const have = new Set(columnsOf(table).map(c => c.name))
  if (!have.has(column)) {
    db.exec(ddl(`ALTER TABLE ${qi(table)} ADD COLUMN ${qi(column)} ${sqlDef}`))
  }
}

function ensureRuntimeColumns() {
  ensureColumn('sessions', 'device_id', 'TEXT')
  ensureColumn('sessions', 'pw_fingerprint', 'TEXT')
  ensureColumn('users', 'role_grant_sig', 'TEXT')
  ensureColumn('users', 'role_granted_by', 'INTEGER')
  ensureColumn('users', 'last_totp_step', 'INTEGER')
  ensureColumn('crm_vault_leads', 'phone_last4', "TEXT NOT NULL DEFAULT ''")
  ensureColumn('case_logins', 'permanent_ref', 'TEXT')
  if (tableExists('case_logins')) {
    db.exec(`CREATE INDEX IF NOT EXISTS ix_case_logins_perm_ref ON case_logins(permanent_ref)`)
  }
  if (tableExists('cold_calls')) {
    ensureColumn('cold_calls', 'full_name', 'TEXT')
    ensureColumn('cold_calls', 'email', 'TEXT')
    ensureColumn('cold_calls', 'company', 'TEXT')
    ensureColumn('cold_calls', 'nationality', 'TEXT')
    ensureColumn('cold_calls', 'monthly_salary_aed', 'INTEGER')
    ensureColumn('cold_calls', 'property_interest', 'TEXT')
    ensureColumn('cold_calls', 'loan_amount_aed', 'INTEGER')
    ensureColumn('cold_calls', 'attempt_count', 'INTEGER')
    ensureColumn('cold_calls', 'particular_remarks', 'TEXT')
    ensureColumn('cold_calls', 'callback_at', 'TEXT')
    ensureColumn('cold_calls', 'callback_condition', 'TEXT')
    ensureColumn('cold_calls', 'callback_notes', 'TEXT')
    ensureColumn('cold_calls', 'assigned_to', 'INTEGER')
    ensureColumn('cold_calls', 'converted_lead_id', 'INTEGER')
    ensureColumn('cold_calls', 'permanent_ref', 'TEXT')
    const firstTime = !columnsOf('cold_calls').some(c => c.name === 'phone_key')
    ensureColumn('cold_calls', 'list_id', 'INTEGER')
    ensureColumn('cold_calls', 'row_no', 'INTEGER')
    ensureColumn('cold_calls', 'phone_key', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('cold_calls', 'source_json', 'TEXT')
    ensureColumn('cold_calls', 'assigned_by', 'INTEGER')
    ensureColumn('cold_calls', 'assigned_at', 'TEXT')
    ensureColumn('cold_calls', 'last_report_at', 'TEXT')
    if (firstTime) {
      // Older rows: one spelling of each result and one place for the callback time, so the sheet can be filtered in the database.
      db.exec(`UPDATE cold_calls SET status = CASE LOWER(TRIM(COALESCE(status,'')))
        WHEN 'no answer' THEN 'no_answer' WHEN 'callback later' THEN 'callback' WHEN 'follow-up required' THEN 'follow_up' WHEN 'follow up' THEN 'follow_up'
        WHEN 'interested - lead generated' THEN 'converted' WHEN 'not interested' THEN 'not_interested' WHEN 'not interested / dnc' THEN 'dnc' WHEN 'cancelled' THEN 'not_interested'
        WHEN '' THEN 'new' ELSE LOWER(TRIM(status)) END`)
      if (columnsOf('cold_calls').some(c => c.name === 'follow_up_date')) {
        db.exec(`UPDATE cold_calls SET callback_at = follow_up_date || 'T' || COALESCE(NULLIF(follow_up_time,''), '11:00') WHERE callback_at IS NULL AND COALESCE(follow_up_date,'') <> ''`)
      }
    }
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_list_id ON cold_calls(list_id, row_no)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_assigned ON cold_calls(assigned_to, status)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_phone_key ON cold_calls(phone_key)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_perm_ref ON cold_calls(permanent_ref)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_callback ON cold_calls(callback_at)`)
    db.exec(`CREATE INDEX IF NOT EXISTS ix_cold_calls_list ON cold_calls(list_name)`)
  }
  if (tableExists('calling_lists')) {
    ensureColumn('calling_lists', 'dncr_checked_at', 'TEXT')
    ensureColumn('calling_lists', 'dncr_checked_by', "TEXT NOT NULL DEFAULT ''")
  }
  if (tableExists('social_campaigns')) {
    ensureColumn('social_campaigns', 'hashtags', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('social_campaigns', 'platforms_json', "TEXT NOT NULL DEFAULT '[]'")
    ensureColumn('social_campaigns', 'media_url', 'TEXT')
    ensureColumn('social_campaigns', 'media_name', 'TEXT')
    ensureColumn('social_campaigns', 'media_mime', 'TEXT')
    ensureColumn('social_campaigns', 'due_date', 'TEXT')
    ensureColumn('social_campaigns', 'priority', "TEXT NOT NULL DEFAULT 'normal'")
    ensureColumn('social_campaigns', 'created_by_name', 'TEXT')
  }
  if (tableExists('video_calls')) {
    ensureColumn('video_calls', 'title', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('video_calls', 'kind', "TEXT NOT NULL DEFAULT 'voice'")
    ensureColumn('video_calls', 'status', "TEXT NOT NULL DEFAULT 'ringing'")
    ensureColumn('video_calls', 'caller_name', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('video_calls', 'callee_id', 'INTEGER')
    ensureColumn('video_calls', 'callee_name', "TEXT NOT NULL DEFAULT ''")
    ensureColumn('video_calls', 'is_group', 'INTEGER NOT NULL DEFAULT 0')
    ensureColumn('video_calls', 'invitees_json', "TEXT NOT NULL DEFAULT '[]'")
    ensureColumn('video_calls', 'joined_json', "TEXT NOT NULL DEFAULT '[]'")
    ensureColumn('video_calls', 'declined_json', "TEXT NOT NULL DEFAULT '[]'")
    ensureColumn('video_calls', 'answered_at', 'TEXT')
    ensureColumn('video_calls', 'ended_at', 'TEXT')
    ensureColumn('video_calls', 'updated_at', 'TEXT')
    db.exec(`CREATE INDEX IF NOT EXISTS ix_video_calls_status ON video_calls(status, created_at)`)
  }
}

function syncEntity(def: EntityDef) {
  const t = def.key
  const exists = tableExists(t)
  const fields = storedFields(def)
  if (!exists) {
    const cols = fields.map(f => `${qi(f.name)} ${colType(f)}`)
    db.exec(`CREATE TABLE ${qi(t)} (
      id ${onPg() ? 'BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'},
      ${cols.join(',\n      ')}${cols.length ? ',' : ''}
      custom TEXT,
      version ${onPg() ? 'BIGINT' : 'INTEGER'} NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by ${onPg() ? 'BIGINT' : 'INTEGER'}, updated_by ${onPg() ? 'BIGINT' : 'INTEGER'}, deleted_at TEXT
    )`)
  } else {
    const have = new Set(columnsOf(t).map(c => c.name))
    for (const f of fields) {
      if (!have.has(f.name)) db.exec(`ALTER TABLE ${qi(t)} ADD COLUMN ${qi(f.name)} ${colType(f)}`)
    }
  }
  for (const f of fields) {
    if (f.unique) {
      const nonEmpty = colType(f) === 'TEXT' ? ` AND ${qi(f.name)} <> ''` : ''
      db.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${qi(`ux_${t}_${f.name}`)} ON ${qi(t)}(${qi(f.name)}) WHERE deleted_at IS NULL AND ${qi(f.name)} IS NOT NULL${nonEmpty}`,
      )
    } else if (f.type === 'ref' || f.name === def.statusField || f.search || (f.type === 'date' && f.list)) {
      db.exec(`CREATE INDEX IF NOT EXISTS ${qi(`ix_${t}_${f.name}`)} ON ${qi(t)}(${qi(f.name)})`)
    }
  }
  db.exec(`CREATE INDEX IF NOT EXISTS ${qi(`ix_${t}_deleted`)} ON ${qi(t)}(deleted_at)`)
}
