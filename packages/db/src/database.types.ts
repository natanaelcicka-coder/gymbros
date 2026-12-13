// GENERADO por tools/db/gen-types.mjs a partir de supabase/migrations. No editar a mano.
// Para regenerarlo: pnpm db:types

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      admin_access_grants: {
        Row: {
        id: string;
        staff_user_id: string;
        gym_id: string | null;
        target_user_id: string | null;
        data_scope: string;
        reason: string;
        approved_by: string;
        starts_at: string;
        expires_at: string;
        closed_at: string | null;
        };
        Insert: {
        id?: string;
        staff_user_id?: string;
        gym_id?: string | null;
        target_user_id?: string | null;
        data_scope?: string;
        reason?: string;
        approved_by?: string;
        starts_at?: string;
        expires_at?: string;
        closed_at?: string | null;
        };
        Update: {
        id?: string;
        staff_user_id?: string;
        gym_id?: string | null;
        target_user_id?: string | null;
        data_scope?: string;
        reason?: string;
        approved_by?: string;
        starts_at?: string;
        expires_at?: string;
        closed_at?: string | null;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
        id: number;
        occurred_at: string;
        actor_id: string | null;
        actor_kind: string;
        action: string;
        gym_id: string | null;
        target_type: string | null;
        target_id: string | null;
        reason: string | null;
        metadata: Json;
        };
        Insert: {
        id?: number;
        occurred_at?: string;
        actor_id?: string | null;
        actor_kind?: string;
        action?: string;
        gym_id?: string | null;
        target_type?: string | null;
        target_id?: string | null;
        reason?: string | null;
        metadata?: Json;
        };
        Update: {
        id?: number;
        occurred_at?: string;
        actor_id?: string | null;
        actor_kind?: string;
        action?: string;
        gym_id?: string | null;
        target_type?: string | null;
        target_id?: string | null;
        reason?: string | null;
        metadata?: Json;
        };
        Relationships: [];
      };
      auto_notice_log: {
        Row: {
        id: number;
        gym_id: string;
        gym_member_id: string;
        rule: string;
        sent_on: string;
        created_at: string;
        };
        Insert: {
        id?: number;
        gym_id?: string;
        gym_member_id?: string;
        rule?: string;
        sent_on?: string;
        created_at?: string;
        };
        Update: {
        id?: number;
        gym_id?: string;
        gym_member_id?: string;
        rule?: string;
        sent_on?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      body_measurements: {
        Row: {
        id: string;
        user_id: string;
        measured_on: string;
        payload_encrypted: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        user_id?: string;
        measured_on?: string;
        payload_encrypted?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        user_id?: string;
        measured_on?: string;
        payload_encrypted?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      body_profiles: {
        Row: {
        user_id: string;
        sex: string | null;
        consent_version: number | null;
        consent_at: string | null;
        reminder_months: number;
        created_at: string;
        updated_at: string;
        sex_encrypted: string | null;
        };
        Insert: {
        user_id?: string;
        sex?: string | null;
        consent_version?: number | null;
        consent_at?: string | null;
        reminder_months?: number;
        created_at?: string;
        updated_at?: string;
        sex_encrypted?: string | null;
        };
        Update: {
        user_id?: string;
        sex?: string | null;
        consent_version?: number | null;
        consent_at?: string | null;
        reminder_months?: number;
        created_at?: string;
        updated_at?: string;
        sex_encrypted?: string | null;
        };
        Relationships: [];
      };
      cash_alerts: {
        Row: {
        id: string;
        gym_id: string;
        kind: string;
        staff_user_id: string | null;
        source_id: string;
        metric: number;
        threshold: number;
        window_days: number | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        kind?: string;
        staff_user_id?: string | null;
        source_id?: string;
        metric?: number;
        threshold?: number;
        window_days?: number | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        kind?: string;
        staff_user_id?: string | null;
        source_id?: string;
        metric?: number;
        threshold?: number;
        window_days?: number | null;
        created_at?: string;
        };
        Relationships: [];
      };
      chain_gym_invites: {
        Row: {
        id: string;
        chain_id: string;
        gym_id: string;
        share_level: string | null;
        status: string;
        invited_by: string;
        resolved_by: string | null;
        created_at: string;
        resolved_at: string | null;
        };
        Insert: {
        id?: string;
        chain_id?: string;
        gym_id?: string;
        share_level?: string | null;
        status?: string;
        invited_by?: string;
        resolved_by?: string | null;
        created_at?: string;
        resolved_at?: string | null;
        };
        Update: {
        id?: string;
        chain_id?: string;
        gym_id?: string;
        share_level?: string | null;
        status?: string;
        invited_by?: string;
        resolved_by?: string | null;
        created_at?: string;
        resolved_at?: string | null;
        };
        Relationships: [];
      };
      chain_gyms: {
        Row: {
        chain_id: string;
        gym_id: string;
        share_level: string;
        added_by: string;
        joined_at: string;
        };
        Insert: {
        chain_id?: string;
        gym_id?: string;
        share_level?: string;
        added_by?: string;
        joined_at?: string;
        };
        Update: {
        chain_id?: string;
        gym_id?: string;
        share_level?: string;
        added_by?: string;
        joined_at?: string;
        };
        Relationships: [];
      };
      chain_staff: {
        Row: {
        id: string;
        chain_id: string;
        user_id: string;
        role: string;
        all_gyms: boolean;
        status: string;
        created_at: string;
        revoked_at: string | null;
        };
        Insert: {
        id?: string;
        chain_id?: string;
        user_id?: string;
        role?: string;
        all_gyms?: boolean;
        status?: string;
        created_at?: string;
        revoked_at?: string | null;
        };
        Update: {
        id?: string;
        chain_id?: string;
        user_id?: string;
        role?: string;
        all_gyms?: boolean;
        status?: string;
        created_at?: string;
        revoked_at?: string | null;
        };
        Relationships: [];
      };
      chain_staff_gyms: {
        Row: {
        chain_staff_id: string;
        gym_id: string;
        };
        Insert: {
        chain_staff_id?: string;
        gym_id?: string;
        };
        Update: {
        chain_staff_id?: string;
        gym_id?: string;
        };
        Relationships: [];
      };
      chain_staff_invites: {
        Row: {
        id: string;
        chain_id: string;
        role: string;
        all_gyms: boolean;
        gym_ids: string[];
        email_sha256: string;
        email_hint: string;
        token_sha256: string;
        expires_at: string;
        accepted_at: string | null;
        accepted_by: string | null;
        revoked_at: string | null;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        chain_id?: string;
        role?: string;
        all_gyms?: boolean;
        gym_ids?: string[];
        email_sha256?: string;
        email_hint?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        chain_id?: string;
        role?: string;
        all_gyms?: boolean;
        gym_ids?: string[];
        email_sha256?: string;
        email_hint?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      chains: {
        Row: {
        id: string;
        name: string;
        home_gym_id: string;
        status: string;
        created_by: string;
        created_at: string;
        closed_at: string | null;
        };
        Insert: {
        id?: string;
        name?: string;
        home_gym_id?: string;
        status?: string;
        created_by?: string;
        created_at?: string;
        closed_at?: string | null;
        };
        Update: {
        id?: string;
        name?: string;
        home_gym_id?: string;
        status?: string;
        created_by?: string;
        created_at?: string;
        closed_at?: string | null;
        };
        Relationships: [];
      };
      checkin_tokens: {
        Row: {
        id: string;
        gym_id: string;
        branch_id: string;
        token_sha256: string;
        expires_at: string;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        branch_id?: string;
        token_sha256?: string;
        expires_at?: string;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        branch_id?: string;
        token_sha256?: string;
        expires_at?: string;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      checkins: {
        Row: {
        id: string;
        gym_id: string;
        branch_id: string;
        gym_member_id: string;
        method: string;
        access_status: string;
        created_by: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        branch_id?: string;
        gym_member_id?: string;
        method?: string;
        access_status?: string;
        created_by?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        branch_id?: string;
        gym_member_id?: string;
        method?: string;
        access_status?: string;
        created_by?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_auto_rules: {
        Row: {
        gym_id: string;
        rule: string;
        enabled: boolean;
        days: number;
        message: string;
        updated_by: string | null;
        updated_at: string;
        };
        Insert: {
        gym_id?: string;
        rule?: string;
        enabled?: boolean;
        days?: number;
        message?: string;
        updated_by?: string | null;
        updated_at?: string;
        };
        Update: {
        gym_id?: string;
        rule?: string;
        enabled?: boolean;
        days?: number;
        message?: string;
        updated_by?: string | null;
        updated_at?: string;
        };
        Relationships: [];
      };
      gym_branches: {
        Row: {
        id: string;
        gym_id: string;
        name: string;
        address: string | null;
        active: boolean;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        name?: string;
        address?: string | null;
        active?: boolean;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        name?: string;
        address?: string | null;
        active?: boolean;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_cash_alert_settings: {
        Row: {
        gym_id: string;
        void_count: number;
        void_days: number;
        discount_percent: number;
        late_days: number;
        updated_by: string | null;
        updated_at: string;
        };
        Insert: {
        gym_id?: string;
        void_count?: number;
        void_days?: number;
        discount_percent?: number;
        late_days?: number;
        updated_by?: string | null;
        updated_at?: string;
        };
        Update: {
        gym_id?: string;
        void_count?: number;
        void_days?: number;
        discount_percent?: number;
        late_days?: number;
        updated_by?: string | null;
        updated_at?: string;
        };
        Relationships: [];
      };
      gym_join_links: {
        Row: {
        id: string;
        gym_id: string;
        token_sha256: string;
        active: boolean;
        created_by: string;
        created_at: string;
        revoked_at: string | null;
        token: string | null;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        token_sha256?: string;
        active?: boolean;
        created_by?: string;
        created_at?: string;
        revoked_at?: string | null;
        token?: string | null;
        };
        Update: {
        id?: string;
        gym_id?: string;
        token_sha256?: string;
        active?: boolean;
        created_by?: string;
        created_at?: string;
        revoked_at?: string | null;
        token?: string | null;
        };
        Relationships: [];
      };
      gym_join_requests: {
        Row: {
        id: string;
        gym_id: string;
        user_id: string;
        display_name: string;
        phone_encrypted: string | null;
        phone_hmac: string | null;
        phone_hint: string | null;
        status: string;
        gym_member_id: string | null;
        resolved_by: string | null;
        resolved_at: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        user_id?: string;
        display_name?: string;
        phone_encrypted?: string | null;
        phone_hmac?: string | null;
        phone_hint?: string | null;
        status?: string;
        gym_member_id?: string | null;
        resolved_by?: string | null;
        resolved_at?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        user_id?: string;
        display_name?: string;
        phone_encrypted?: string | null;
        phone_hmac?: string | null;
        phone_hint?: string | null;
        status?: string;
        gym_member_id?: string | null;
        resolved_by?: string | null;
        resolved_at?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_member_invites: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        token_sha256: string;
        expires_at: string;
        accepted_at: string | null;
        accepted_by: string | null;
        revoked_at: string | null;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_members: {
        Row: {
        id: string;
        gym_id: string;
        user_id: string | null;
        display_name: string;
        phone_encrypted: string | null;
        phone_hmac: string | null;
        phone_hint: string | null;
        email_encrypted: string | null;
        email_hmac: string | null;
        email_hint: string | null;
        status: string;
        source: string;
        created_by: string | null;
        created_at: string;
        updated_at: string;
        member_number: number;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        user_id?: string | null;
        display_name?: string;
        phone_encrypted?: string | null;
        phone_hmac?: string | null;
        phone_hint?: string | null;
        email_encrypted?: string | null;
        email_hmac?: string | null;
        email_hint?: string | null;
        status?: string;
        source?: string;
        created_by?: string | null;
        created_at?: string;
        updated_at?: string;
        member_number?: number;
        };
        Update: {
        id?: string;
        gym_id?: string;
        user_id?: string | null;
        display_name?: string;
        phone_encrypted?: string | null;
        phone_hmac?: string | null;
        phone_hint?: string | null;
        email_encrypted?: string | null;
        email_hmac?: string | null;
        email_hint?: string | null;
        status?: string;
        source?: string;
        created_by?: string | null;
        created_at?: string;
        updated_at?: string;
        member_number?: number;
        };
        Relationships: [];
      };
      gym_plan_prices: {
        Row: {
        id: string;
        gym_id: string;
        plan_id: string;
        amount: number;
        currency: string;
        valid_from: string;
        created_by: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        plan_id?: string;
        amount?: number;
        currency?: string;
        valid_from?: string;
        created_by?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        plan_id?: string;
        amount?: number;
        currency?: string;
        valid_from?: string;
        created_by?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_plans: {
        Row: {
        id: string;
        gym_id: string;
        name: string;
        description: string | null;
        period_unit: string;
        period_count: number;
        billing_anchor: string;
        fixed_day: number | null;
        active: boolean;
        created_at: string;
        updated_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        name?: string;
        description?: string | null;
        period_unit?: string;
        period_count?: number;
        billing_anchor?: string;
        fixed_day?: number | null;
        active?: boolean;
        created_at?: string;
        updated_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        name?: string;
        description?: string | null;
        period_unit?: string;
        period_count?: number;
        billing_anchor?: string;
        fixed_day?: number | null;
        active?: boolean;
        created_at?: string;
        updated_at?: string;
        };
        Relationships: [];
      };
      gym_saas_subscriptions: {
        Row: {
        gym_id: string;
        plan_code: string;
        status: string;
        trial_ends_on: string | null;
        current_period_start: string | null;
        current_period_end: string | null;
        grace_until: string | null;
        price_override: number | null;
        updated_at: string;
        discount_percent: number | null;
        discount_from: string | null;
        discount_until: string | null;
        over_limit_since: string | null;
        early_access: boolean;
        courtesy_plan_code: string | null;
        courtesy_from: string | null;
        courtesy_until: string | null;
        };
        Insert: {
        gym_id?: string;
        plan_code?: string;
        status?: string;
        trial_ends_on?: string | null;
        current_period_start?: string | null;
        current_period_end?: string | null;
        grace_until?: string | null;
        price_override?: number | null;
        updated_at?: string;
        discount_percent?: number | null;
        discount_from?: string | null;
        discount_until?: string | null;
        over_limit_since?: string | null;
        early_access?: boolean;
        courtesy_plan_code?: string | null;
        courtesy_from?: string | null;
        courtesy_until?: string | null;
        };
        Update: {
        gym_id?: string;
        plan_code?: string;
        status?: string;
        trial_ends_on?: string | null;
        current_period_start?: string | null;
        current_period_end?: string | null;
        grace_until?: string | null;
        price_override?: number | null;
        updated_at?: string;
        discount_percent?: number | null;
        discount_from?: string | null;
        discount_until?: string | null;
        over_limit_since?: string | null;
        early_access?: boolean;
        courtesy_plan_code?: string | null;
        courtesy_from?: string | null;
        courtesy_until?: string | null;
        };
        Relationships: [];
      };
      gym_settings: {
        Row: {
        gym_id: string;
        grace_days: number;
        due_soon_days: number;
        invoice_lead_days: number;
        late_fee_type: string;
        late_fee_value: number;
        late_fee_after_days: number;
        inactivity_alert_days: number;
        updated_at: string;
        };
        Insert: {
        gym_id?: string;
        grace_days?: number;
        due_soon_days?: number;
        invoice_lead_days?: number;
        late_fee_type?: string;
        late_fee_value?: number;
        late_fee_after_days?: number;
        inactivity_alert_days?: number;
        updated_at?: string;
        };
        Update: {
        gym_id?: string;
        grace_days?: number;
        due_soon_days?: number;
        invoice_lead_days?: number;
        late_fee_type?: string;
        late_fee_value?: number;
        late_fee_after_days?: number;
        inactivity_alert_days?: number;
        updated_at?: string;
        };
        Relationships: [];
      };
      gym_slug_aliases: {
        Row: {
        slug: string;
        gym_id: string;
        created_at: string;
        };
        Insert: {
        slug?: string;
        gym_id?: string;
        created_at?: string;
        };
        Update: {
        slug?: string;
        gym_id?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_staff: {
        Row: {
        id: string;
        gym_id: string;
        user_id: string;
        role: string;
        status: string;
        created_at: string;
        revoked_at: string | null;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        user_id?: string;
        role?: string;
        status?: string;
        created_at?: string;
        revoked_at?: string | null;
        };
        Update: {
        id?: string;
        gym_id?: string;
        user_id?: string;
        role?: string;
        status?: string;
        created_at?: string;
        revoked_at?: string | null;
        };
        Relationships: [];
      };
      gym_staff_invites: {
        Row: {
        id: string;
        gym_id: string;
        role: string;
        email_sha256: string;
        email_hint: string;
        token_sha256: string;
        expires_at: string;
        accepted_at: string | null;
        accepted_by: string | null;
        revoked_at: string | null;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        role?: string;
        email_sha256?: string;
        email_hint?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        role?: string;
        email_sha256?: string;
        email_hint?: string;
        token_sha256?: string;
        expires_at?: string;
        accepted_at?: string | null;
        accepted_by?: string | null;
        revoked_at?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      gym_status_events: {
        Row: {
        id: string;
        gym_id: string;
        from_status: string | null;
        to_status: string;
        reason: string;
        actor_id: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        from_status?: string | null;
        to_status?: string;
        reason?: string;
        actor_id?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        from_status?: string | null;
        to_status?: string;
        reason?: string;
        actor_id?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      gyms: {
        Row: {
        id: string;
        organization_id: string;
        name: string;
        slug: string;
        timezone: string;
        currency: string;
        status: string;
        payment_instructions: string | null;
        created_by: string;
        created_at: string;
        updated_at: string;
        next_member_number: number;
        city: string | null;
        logo_path: string | null;
        listed: boolean;
        join_from_search: boolean;
        slug_changed_at: string | null;
        };
        Insert: {
        id?: string;
        organization_id?: string;
        name?: string;
        slug?: string;
        timezone?: string;
        currency?: string;
        status?: string;
        payment_instructions?: string | null;
        created_by?: string;
        created_at?: string;
        updated_at?: string;
        next_member_number?: number;
        city?: string | null;
        logo_path?: string | null;
        listed?: boolean;
        join_from_search?: boolean;
        slug_changed_at?: string | null;
        };
        Update: {
        id?: string;
        organization_id?: string;
        name?: string;
        slug?: string;
        timezone?: string;
        currency?: string;
        status?: string;
        payment_instructions?: string | null;
        created_by?: string;
        created_at?: string;
        updated_at?: string;
        next_member_number?: number;
        city?: string | null;
        logo_path?: string | null;
        listed?: boolean;
        join_from_search?: boolean;
        slug_changed_at?: string | null;
        };
        Relationships: [];
      };
      invoice_adjustments: {
        Row: {
        id: string;
        gym_id: string;
        invoice_id: string;
        kind: string;
        amount: number;
        reason: string | null;
        created_by: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        invoice_id?: string;
        kind?: string;
        amount?: number;
        reason?: string | null;
        created_by?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        invoice_id?: string;
        kind?: string;
        amount?: number;
        reason?: string | null;
        created_by?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      invoices: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        membership_id: string;
        period_index: number;
        period_start: string;
        period_end: string;
        due_date: string;
        amount: number;
        currency: string;
        plan_price_id: string;
        voided_at: string | null;
        voided_by: string | null;
        void_reason: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        membership_id?: string;
        period_index?: number;
        period_start?: string;
        period_end?: string;
        due_date?: string;
        amount?: number;
        currency?: string;
        plan_price_id?: string;
        voided_at?: string | null;
        voided_by?: string | null;
        void_reason?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        membership_id?: string;
        period_index?: number;
        period_start?: string;
        period_end?: string;
        due_date?: string;
        amount?: number;
        currency?: string;
        plan_price_id?: string;
        voided_at?: string | null;
        voided_by?: string | null;
        void_reason?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      job_runs: {
        Row: {
        id: number;
        job: string;
        started_at: string;
        finished_at: string | null;
        ok: boolean | null;
        processed: number;
        errors: number;
        detail: string | null;
        };
        Insert: {
        id?: number;
        job?: string;
        started_at?: string;
        finished_at?: string | null;
        ok?: boolean | null;
        processed?: number;
        errors?: number;
        detail?: string | null;
        };
        Update: {
        id?: number;
        job?: string;
        started_at?: string;
        finished_at?: string | null;
        ok?: boolean | null;
        processed?: number;
        errors?: number;
        detail?: string | null;
        };
        Relationships: [];
      };
      medical_clearances: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        issued_on: string | null;
        expires_on: string;
        file_path: string | null;
        uploaded_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        issued_on?: string | null;
        expires_on?: string;
        file_path?: string | null;
        uploaded_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        issued_on?: string | null;
        expires_on?: string;
        file_path?: string | null;
        uploaded_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      member_badges: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        badge: string;
        level: number;
        period: string;
        earned_at: string;
        seen_at: string | null;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        badge?: string;
        level?: number;
        period?: string;
        earned_at?: string;
        seen_at?: string | null;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        badge?: string;
        level?: number;
        period?: string;
        earned_at?: string;
        seen_at?: string | null;
        };
        Relationships: [];
      };
      member_imports: {
        Row: {
        id: string;
        gym_id: string;
        created_by: string;
        rows_total: number;
        created_count: number;
        skipped_count: number;
        linked_count: number;
        limit_reached_count: number;
        result: Json | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        created_by?: string;
        rows_total?: number;
        created_count?: number;
        skipped_count?: number;
        linked_count?: number;
        limit_reached_count?: number;
        result?: Json | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        created_by?: string;
        rows_total?: number;
        created_count?: number;
        skipped_count?: number;
        linked_count?: number;
        limit_reached_count?: number;
        result?: Json | null;
        created_at?: string;
        };
        Relationships: [];
      };
      member_transfers: {
        Row: {
        id: string;
        chain_id: string;
        from_gym_id: string;
        from_member_id: string;
        to_gym_id: string;
        to_member_id: string | null;
        status: string;
        consent: string;
        requested_by: string;
        created_at: string;
        resolved_at: string | null;
        };
        Insert: {
        id?: string;
        chain_id?: string;
        from_gym_id?: string;
        from_member_id?: string;
        to_gym_id?: string;
        to_member_id?: string | null;
        status?: string;
        consent?: string;
        requested_by?: string;
        created_at?: string;
        resolved_at?: string | null;
        };
        Update: {
        id?: string;
        chain_id?: string;
        from_gym_id?: string;
        from_member_id?: string;
        to_gym_id?: string;
        to_member_id?: string | null;
        status?: string;
        consent?: string;
        requested_by?: string;
        created_at?: string;
        resolved_at?: string | null;
        };
        Relationships: [];
      };
      memberships: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        plan_id: string;
        status: string;
        start_date: string;
        anchor_date: string;
        periods_emitted: number;
        paused_from: string | null;
        paused_until: string | null;
        cancel_effective_date: string | null;
        cancel_reason: string | null;
        cancelled_by: string | null;
        ended_at: string | null;
        created_by: string | null;
        created_at: string;
        updated_at: string;
        free_from: string | null;
        free_until: string | null;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        plan_id?: string;
        status?: string;
        start_date?: string;
        anchor_date?: string;
        periods_emitted?: number;
        paused_from?: string | null;
        paused_until?: string | null;
        cancel_effective_date?: string | null;
        cancel_reason?: string | null;
        cancelled_by?: string | null;
        ended_at?: string | null;
        created_by?: string | null;
        created_at?: string;
        updated_at?: string;
        free_from?: string | null;
        free_until?: string | null;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        plan_id?: string;
        status?: string;
        start_date?: string;
        anchor_date?: string;
        periods_emitted?: number;
        paused_from?: string | null;
        paused_until?: string | null;
        cancel_effective_date?: string | null;
        cancel_reason?: string | null;
        cancelled_by?: string | null;
        ended_at?: string | null;
        created_by?: string | null;
        created_at?: string;
        updated_at?: string;
        free_from?: string | null;
        free_until?: string | null;
        };
        Relationships: [];
      };
      mfa_activations: {
        Row: {
        user_id: string;
        first_verified_at: string;
        };
        Insert: {
        user_id?: string;
        first_verified_at?: string;
        };
        Update: {
        user_id?: string;
        first_verified_at?: string;
        };
        Relationships: [];
      };
      notification_deliveries: {
        Row: {
        id: string;
        gym_id: string | null;
        user_id: string | null;
        gym_member_id: string | null;
        channel: string;
        template: string;
        payload: Json;
        status: string;
        attempts: number;
        last_error: string | null;
        provider_message_id: string | null;
        dedupe_key: string;
        not_before: string;
        locked_until: string | null;
        sent_at: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string | null;
        user_id?: string | null;
        gym_member_id?: string | null;
        channel?: string;
        template?: string;
        payload?: Json;
        status?: string;
        attempts?: number;
        last_error?: string | null;
        provider_message_id?: string | null;
        dedupe_key?: string;
        not_before?: string;
        locked_until?: string | null;
        sent_at?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string | null;
        user_id?: string | null;
        gym_member_id?: string | null;
        channel?: string;
        template?: string;
        payload?: Json;
        status?: string;
        attempts?: number;
        last_error?: string | null;
        provider_message_id?: string | null;
        dedupe_key?: string;
        not_before?: string;
        locked_until?: string | null;
        sent_at?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      notification_preferences: {
        Row: {
        user_id: string;
        email_enabled: boolean;
        push_enabled: boolean;
        updated_at: string;
        motivation_enabled: boolean;
        };
        Insert: {
        user_id?: string;
        email_enabled?: boolean;
        push_enabled?: boolean;
        updated_at?: string;
        motivation_enabled?: boolean;
        };
        Update: {
        user_id?: string;
        email_enabled?: boolean;
        push_enabled?: boolean;
        updated_at?: string;
        motivation_enabled?: boolean;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
        id: string;
        user_id: string;
        gym_id: string | null;
        template: string;
        payload: Json;
        dedupe_key: string;
        read_at: string | null;
        created_at: string;
        };
        Insert: {
        id?: string;
        user_id?: string;
        gym_id?: string | null;
        template?: string;
        payload?: Json;
        dedupe_key?: string;
        read_at?: string | null;
        created_at?: string;
        };
        Update: {
        id?: string;
        user_id?: string;
        gym_id?: string | null;
        template?: string;
        payload?: Json;
        dedupe_key?: string;
        read_at?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      organizations: {
        Row: {
        id: string;
        name: string;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        name?: string;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        name?: string;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      owner_report_optouts: {
        Row: {
        gym_id: string;
        user_id: string;
        created_at: string;
        };
        Insert: {
        gym_id?: string;
        user_id?: string;
        created_at?: string;
        };
        Update: {
        gym_id?: string;
        user_id?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      owner_report_runs: {
        Row: {
        id: string;
        gym_id: string;
        frequency: string;
        period_start: string;
        period_end: string;
        figures: Json;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        frequency?: string;
        period_start?: string;
        period_end?: string;
        figures?: Json;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        frequency?: string;
        period_start?: string;
        period_end?: string;
        figures?: Json;
        created_at?: string;
        };
        Relationships: [];
      };
      owner_report_settings: {
        Row: {
        gym_id: string;
        frequency: string;
        updated_by: string | null;
        updated_at: string;
        };
        Insert: {
        gym_id?: string;
        frequency?: string;
        updated_by?: string | null;
        updated_at?: string;
        };
        Update: {
        gym_id?: string;
        frequency?: string;
        updated_by?: string | null;
        updated_at?: string;
        };
        Relationships: [];
      };
      payment_allocations: {
        Row: {
        id: string;
        gym_id: string;
        payment_id: string;
        invoice_id: string;
        amount: number;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        payment_id?: string;
        invoice_id?: string;
        amount?: number;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        payment_id?: string;
        invoice_id?: string;
        amount?: number;
        created_at?: string;
        };
        Relationships: [];
      };
      payment_voids: {
        Row: {
        payment_id: string;
        gym_id: string;
        reason: string;
        voided_by: string;
        created_at: string;
        };
        Insert: {
        payment_id?: string;
        gym_id?: string;
        reason?: string;
        voided_by?: string;
        created_at?: string;
        };
        Update: {
        payment_id?: string;
        gym_id?: string;
        reason?: string;
        voided_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
        id: string;
        gym_id: string;
        gym_member_id: string;
        amount: number;
        currency: string;
        method: string;
        paid_at: string;
        reference: string | null;
        notes: string | null;
        registered_by: string;
        idempotency_key: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        amount?: number;
        currency?: string;
        method?: string;
        paid_at?: string;
        reference?: string | null;
        notes?: string | null;
        registered_by?: string;
        idempotency_key?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        gym_member_id?: string;
        amount?: number;
        currency?: string;
        method?: string;
        paid_at?: string;
        reference?: string | null;
        notes?: string | null;
        registered_by?: string;
        idempotency_key?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      platform_staff: {
        Row: {
        user_id: string;
        role: string;
        active: boolean;
        created_by: string | null;
        created_at: string;
        };
        Insert: {
        user_id?: string;
        role?: string;
        active?: boolean;
        created_by?: string | null;
        created_at?: string;
        };
        Update: {
        user_id?: string;
        role?: string;
        active?: boolean;
        created_by?: string | null;
        created_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
        user_id: string;
        display_name: string;
        adult_declared_at: string | null;
        terms_version: string | null;
        terms_accepted_at: string | null;
        privacy_version: string | null;
        privacy_accepted_at: string | null;
        created_at: string;
        updated_at: string;
        avatar_path: string | null;
        };
        Insert: {
        user_id?: string;
        display_name?: string;
        adult_declared_at?: string | null;
        terms_version?: string | null;
        terms_accepted_at?: string | null;
        privacy_version?: string | null;
        privacy_accepted_at?: string | null;
        created_at?: string;
        updated_at?: string;
        avatar_path?: string | null;
        };
        Update: {
        user_id?: string;
        display_name?: string;
        adult_declared_at?: string | null;
        terms_version?: string | null;
        terms_accepted_at?: string | null;
        privacy_version?: string | null;
        privacy_accepted_at?: string | null;
        created_at?: string;
        updated_at?: string;
        avatar_path?: string | null;
        };
        Relationships: [];
      };
      promo_codes: {
        Row: {
        id: string;
        code: string;
        kind: string;
        plan_code: string | null;
        free_days: number | null;
        percent_off: number | null;
        discount_months: number | null;
        expires_on: string | null;
        max_redemptions: number | null;
        active: boolean;
        note: string | null;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        code?: string;
        kind?: string;
        plan_code?: string | null;
        free_days?: number | null;
        percent_off?: number | null;
        discount_months?: number | null;
        expires_on?: string | null;
        max_redemptions?: number | null;
        active?: boolean;
        note?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        code?: string;
        kind?: string;
        plan_code?: string | null;
        free_days?: number | null;
        percent_off?: number | null;
        discount_months?: number | null;
        expires_on?: string | null;
        max_redemptions?: number | null;
        active?: boolean;
        note?: string | null;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      promo_redemptions: {
        Row: {
        id: string;
        promo_code_id: string;
        gym_id: string;
        redeemed_by: string;
        redeemed_at: string;
        };
        Insert: {
        id?: string;
        promo_code_id?: string;
        gym_id?: string;
        redeemed_by?: string;
        redeemed_at?: string;
        };
        Update: {
        id?: string;
        promo_code_id?: string;
        gym_id?: string;
        redeemed_by?: string;
        redeemed_at?: string;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
        id: string;
        user_id: string;
        endpoint: string;
        p256dh: string;
        auth_secret: string;
        created_at: string;
        last_used_at: string | null;
        };
        Insert: {
        id?: string;
        user_id?: string;
        endpoint?: string;
        p256dh?: string;
        auth_secret?: string;
        created_at?: string;
        last_used_at?: string | null;
        };
        Update: {
        id?: string;
        user_id?: string;
        endpoint?: string;
        p256dh?: string;
        auth_secret?: string;
        created_at?: string;
        last_used_at?: string | null;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
        bucket: string;
        window_start: string;
        hits: number;
        };
        Insert: {
        bucket?: string;
        window_start?: string;
        hits?: number;
        };
        Update: {
        bucket?: string;
        window_start?: string;
        hits?: number;
        };
        Relationships: [];
      };
      roadmap_options: {
        Row: {
        id: string;
        title: string;
        description: string | null;
        active: boolean;
        sort_order: number;
        created_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        title?: string;
        description?: string | null;
        active?: boolean;
        sort_order?: number;
        created_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        title?: string;
        description?: string | null;
        active?: boolean;
        sort_order?: number;
        created_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      roadmap_votes: {
        Row: {
        id: string;
        gym_id: string;
        option_id: string;
        quarter: string;
        voted_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        option_id?: string;
        quarter?: string;
        voted_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        option_id?: string;
        quarter?: string;
        voted_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      saas_features: {
        Row: {
        code: string;
        label: string;
        sort_order: number;
        beta: boolean;
        };
        Insert: {
        code?: string;
        label?: string;
        sort_order?: number;
        beta?: boolean;
        };
        Update: {
        code?: string;
        label?: string;
        sort_order?: number;
        beta?: boolean;
        };
        Relationships: [];
      };
      saas_invoices: {
        Row: {
        id: string;
        gym_id: string;
        plan_code: string;
        period_start: string;
        period_end: string;
        due_date: string;
        amount: number;
        currency: string;
        voided_at: string | null;
        void_reason: string | null;
        arca_cae: string | null;
        issued_by: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string;
        plan_code?: string;
        period_start?: string;
        period_end?: string;
        due_date?: string;
        amount?: number;
        currency?: string;
        voided_at?: string | null;
        void_reason?: string | null;
        arca_cae?: string | null;
        issued_by?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string;
        plan_code?: string;
        period_start?: string;
        period_end?: string;
        due_date?: string;
        amount?: number;
        currency?: string;
        voided_at?: string | null;
        void_reason?: string | null;
        arca_cae?: string | null;
        issued_by?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      saas_payments: {
        Row: {
        id: string;
        saas_invoice_id: string;
        gym_id: string;
        amount: number;
        method: string;
        paid_at: string;
        reference: string | null;
        registered_by: string;
        idempotency_key: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        saas_invoice_id?: string;
        gym_id?: string;
        amount?: number;
        method?: string;
        paid_at?: string;
        reference?: string | null;
        registered_by?: string;
        idempotency_key?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        saas_invoice_id?: string;
        gym_id?: string;
        amount?: number;
        method?: string;
        paid_at?: string;
        reference?: string | null;
        registered_by?: string;
        idempotency_key?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      saas_plan_features: {
        Row: {
        plan_code: string;
        feature: string;
        enabled: boolean;
        };
        Insert: {
        plan_code?: string;
        feature?: string;
        enabled?: boolean;
        };
        Update: {
        plan_code?: string;
        feature?: string;
        enabled?: boolean;
        };
        Relationships: [];
      };
      saas_plans: {
        Row: {
        code: string;
        name: string;
        max_active_members: number | null;
        max_staff: number | null;
        max_branches: number | null;
        monthly_price: number;
        currency: string;
        active: boolean;
        sort_order: number;
        max_csv_exports_per_day: number | null;
        };
        Insert: {
        code?: string;
        name?: string;
        max_active_members?: number | null;
        max_staff?: number | null;
        max_branches?: number | null;
        monthly_price?: number;
        currency?: string;
        active?: boolean;
        sort_order?: number;
        max_csv_exports_per_day?: number | null;
        };
        Update: {
        code?: string;
        name?: string;
        max_active_members?: number | null;
        max_staff?: number | null;
        max_branches?: number | null;
        monthly_price?: number;
        currency?: string;
        active?: boolean;
        sort_order?: number;
        max_csv_exports_per_day?: number | null;
        };
        Relationships: [];
      };
      support_notes: {
        Row: {
        id: string;
        gym_id: string | null;
        user_id: string | null;
        staff_user_id: string;
        body_encrypted: string;
        created_at: string;
        };
        Insert: {
        id?: string;
        gym_id?: string | null;
        user_id?: string | null;
        staff_user_id?: string;
        body_encrypted?: string;
        created_at?: string;
        };
        Update: {
        id?: string;
        gym_id?: string | null;
        user_id?: string | null;
        staff_user_id?: string;
        body_encrypted?: string;
        created_at?: string;
        };
        Relationships: [];
      };
      usage_snapshots: {
        Row: {
        gym_id: string;
        snapshot_date: string;
        active_members: number;
        staff_count: number;
        branch_count: number;
        checkins_7d: number;
        };
        Insert: {
        gym_id?: string;
        snapshot_date?: string;
        active_members?: number;
        staff_count?: number;
        branch_count?: number;
        checkins_7d?: number;
        };
        Update: {
        gym_id?: string;
        snapshot_date?: string;
        active_members?: number;
        staff_count?: number;
        branch_count?: number;
        checkins_7d?: number;
        };
        Relationships: [];
      };
      user_contacts: {
        Row: {
        id: string;
        user_id: string;
        kind: string;
        value_encrypted: string;
        value_hmac: string;
        value_hint: string;
        verified_at: string | null;
        verification_method: string | null;
        verified_by: string | null;
        created_at: string;
        updated_at: string;
        };
        Insert: {
        id?: string;
        user_id?: string;
        kind?: string;
        value_encrypted?: string;
        value_hmac?: string;
        value_hint?: string;
        verified_at?: string | null;
        verification_method?: string | null;
        verified_by?: string | null;
        created_at?: string;
        updated_at?: string;
        };
        Update: {
        id?: string;
        user_id?: string;
        kind?: string;
        value_encrypted?: string;
        value_hmac?: string;
        value_hint?: string;
        verified_at?: string | null;
        verification_method?: string | null;
        verified_by?: string | null;
        created_at?: string;
        updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      invoice_balances: {
        Row: {
        invoice_id: string | null;
        gym_id: string | null;
        gym_member_id: string | null;
        membership_id: string | null;
        period_start: string | null;
        period_end: string | null;
        due_date: string | null;
        currency: string | null;
        amount: number | null;
        adjustments: number | null;
        paid: number | null;
        balance: number | null;
        status: string | null;
        };
        Insert: {
        invoice_id?: string | null;
        gym_id?: string | null;
        gym_member_id?: string | null;
        membership_id?: string | null;
        period_start?: string | null;
        period_end?: string | null;
        due_date?: string | null;
        currency?: string | null;
        amount?: number | null;
        adjustments?: number | null;
        paid?: number | null;
        balance?: number | null;
        status?: string | null;
        };
        Update: {
        invoice_id?: string | null;
        gym_id?: string | null;
        gym_member_id?: string | null;
        membership_id?: string | null;
        period_start?: string | null;
        period_end?: string | null;
        due_date?: string | null;
        currency?: string | null;
        amount?: number | null;
        adjustments?: number | null;
        paid?: number | null;
        balance?: number | null;
        status?: string | null;
        };
        Relationships: [];
      };
      member_credits: {
        Row: {
        gym_id: string | null;
        gym_member_id: string | null;
        credit: number | null;
        };
        Insert: {
        gym_id?: string | null;
        gym_member_id?: string | null;
        credit?: number | null;
        };
        Update: {
        gym_id?: string | null;
        gym_member_id?: string | null;
        credit?: number | null;
        };
        Relationships: [];
      };
      saas_invoice_balances: {
        Row: {
        invoice_id: string | null;
        gym_id: string | null;
        plan_code: string | null;
        period_start: string | null;
        period_end: string | null;
        due_date: string | null;
        currency: string | null;
        amount: number | null;
        paid: number | null;
        balance: number | null;
        status: string | null;
        voided_at: string | null;
        arca_cae: string | null;
        };
        Insert: {
        invoice_id?: string | null;
        gym_id?: string | null;
        plan_code?: string | null;
        period_start?: string | null;
        period_end?: string | null;
        due_date?: string | null;
        currency?: string | null;
        amount?: number | null;
        paid?: number | null;
        balance?: number | null;
        status?: string | null;
        voided_at?: string | null;
        arca_cae?: string | null;
        };
        Update: {
        invoice_id?: string | null;
        gym_id?: string | null;
        plan_code?: string | null;
        period_start?: string | null;
        period_end?: string | null;
        due_date?: string | null;
        currency?: string | null;
        amount?: number | null;
        paid?: number | null;
        balance?: number | null;
        status?: string | null;
        voided_at?: string | null;
        arca_cae?: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      accept_chain_staff_invite: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      accept_member_invite: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      accept_staff_invite: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      add_invoice_adjustment: {
        Args: {
          p_gym_id: string;
          p_invoice_id: string;
          p_kind: string;
          p_amount: number;
          p_reason: string;
        };
        Returns: Json;
      };
      add_own_gym_to_chain: {
        Args: {
          p_chain_id: string;
          p_gym_id: string;
        };
        Returns: Json;
      };
      admin_add_support_note: {
        Args: {
          p_gym_id: string;
          p_user_id: string;
          p_body_encrypted: string;
        };
        Returns: string;
      };
      admin_audit_search: {
        Args: {
          p_query: string;
          p_gym_id: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      admin_change_gym_plan: {
        Args: {
          p_gym_id: string;
          p_plan_code: string;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_close_access_grant: {
        Args: {
          p_grant_id: string;
        };
        Returns: Json;
      };
      admin_create_promo_code: {
        Args: {
          p_code: string;
          p_kind: string;
          p_plan_code: string;
          p_free_days: number;
          p_percent_off: number;
          p_discount_months: number;
          p_expires_on: string;
          p_max_redemptions: number;
          p_note: string;
        };
        Returns: Json;
      };
      admin_delivery_stats: {
        Args: never;
        Returns: Json;
      };
      admin_extend_trial: {
        Args: {
          p_gym_id: string;
          p_until: string;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_get_chain: {
        Args: {
          p_chain_id: string;
        };
        Returns: Json;
      };
      admin_growth: {
        Args: {
          p_gym_id?: string;
        };
        Returns: Json;
      };
      admin_gym_detail: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      admin_gym_staff: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      admin_issue_saas_invoice: {
        Args: {
          p_gym_id: string;
          p_period_start: string;
          p_period_end: string;
          p_due_date: string;
          p_amount?: number;
        };
        Returns: Json;
      };
      admin_job_runs: {
        Args: {
          p_limit?: number;
        };
        Returns: Json;
      };
      admin_landing_published: {
        Args: {
          p_images: number;
        };
        Returns: Json;
      };
      admin_list_access_grants: {
        Args: never;
        Returns: Json;
      };
      admin_list_chains: {
        Args: {
          p_search?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: (Json)[];
      };
      admin_list_gyms: {
        Args: {
          p_search?: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: (Json)[];
      };
      admin_list_platform_staff: {
        Args: never;
        Returns: Json;
      };
      admin_list_promo_codes: {
        Args: never;
        Returns: Json;
      };
      admin_list_saas_invoices: {
        Args: {
          p_status?: string;
          p_overdue?: boolean;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      admin_list_support_notes: {
        Args: {
          p_user_id?: string;
          p_gym_id?: string;
        };
        Returns: Json;
      };
      admin_open_access_grant: {
        Args: {
          p_gym_id: string;
          p_target_user_id: string;
          p_data_scope: string;
          p_reason: string;
          p_minutes?: number;
        };
        Returns: string;
      };
      admin_overview: {
        Args: never;
        Returns: Json;
      };
      admin_promo_redemptions: {
        Args: {
          p_id: string;
        };
        Returns: Json;
      };
      admin_register_saas_payment: {
        Args: {
          p_invoice_id: string;
          p_amount: number;
          p_method: string;
          p_paid_at: string;
          p_reference: string;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      admin_reveal_user_phone: {
        Args: {
          p_grant_id: string;
          p_user_id: string;
        };
        Returns: string;
      };
      admin_roadmap_results: {
        Args: {
          p_quarter?: string;
        };
        Returns: (Json)[];
      };
      admin_save_roadmap_option: {
        Args: {
          p_id: string;
          p_title: string;
          p_description: string;
          p_active: boolean;
          p_reason: string;
        };
        Returns: string;
      };
      admin_search_user: {
        Args: {
          p_email?: string;
          p_phone_hmac?: string;
        };
        Returns: Json;
      };
      admin_set_arca_cae: {
        Args: {
          p_invoice_id: string;
          p_cae: string;
        };
        Returns: Json;
      };
      admin_set_early_access: {
        Args: {
          p_gym_id: string;
          p_enabled: boolean;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_set_feature_beta: {
        Args: {
          p_feature: string;
          p_beta: boolean;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_set_gym_courtesy: {
        Args: {
          p_gym_id: string;
          p_until: string;
        };
        Returns: Json;
      };
      admin_set_gym_status: {
        Args: {
          p_gym_id: string;
          p_status: string;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_set_plan_feature: {
        Args: {
          p_plan_code: string;
          p_feature: string;
          p_enabled: boolean;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_set_platform_staff: {
        Args: {
          p_user_id: string;
          p_role: string;
          p_active: boolean;
        };
        Returns: Json;
      };
      admin_set_price_override: {
        Args: {
          p_gym_id: string;
          p_price: number;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_set_promo_code_active: {
        Args: {
          p_id: string;
          p_active: boolean;
        };
        Returns: Json;
      };
      admin_signup_funnel: {
        Args: {
          p_days: number;
        };
        Returns: Json;
      };
      admin_update_saas_plan: {
        Args: {
          p_code: string;
          p_max_active_members: number;
          p_max_staff: number;
          p_max_branches: number;
          p_max_csv_exports_per_day: number;
          p_monthly_price: number;
          p_reason: string;
        };
        Returns: Json;
      };
      admin_void_saas_invoice: {
        Args: {
          p_invoice_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      archive_gym_member: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      cancel_chain_gym_invite: {
        Args: {
          p_invite_id: string;
        };
        Returns: Json;
      };
      cancel_member_transfer: {
        Args: {
          p_transfer_id: string;
        };
        Returns: Json;
      };
      cancel_membership: {
        Args: {
          p_gym_id: string;
          p_membership_id: string;
          p_effective_date: string;
          p_reason: string;
        };
        Returns: Json;
      };
      cancel_scheduled_price: {
        Args: {
          p_gym_id: string;
          p_price_id: string;
        };
        Returns: Json;
      };
      cast_roadmap_vote: {
        Args: {
          p_gym_id: string;
          p_option_id: string;
        };
        Returns: number;
      };
      chain_report: {
        Args: {
          p_chain_id: string;
          p_from: string;
          p_to: string;
        };
        Returns: Json;
      };
      change_staff_role: {
        Args: {
          p_gym_id: string;
          p_staff_id: string;
          p_role: string;
        };
        Returns: Json;
      };
      check_gym_handle: {
        Args: {
          p_slug: string;
          p_city?: string;
        };
        Returns: Json;
      };
      check_promo_code: {
        Args: {
          p_code: string;
        };
        Returns: Json;
      };
      checkin_by_qr: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      checkin_manual: {
        Args: {
          p_gym_id: string;
          p_gym_member_id: string;
          p_branch_id: string;
        };
        Returns: Json;
      };
      choose_saas_plan: {
        Args: {
          p_gym_id: string;
          p_plan_code: string;
        };
        Returns: Json;
      };
      clear_membership_pause: {
        Args: {
          p_gym_id: string;
          p_membership_id: string;
        };
        Returns: Json;
      };
      clear_my_avatar: {
        Args: never;
        Returns: string;
      };
      close_chain: {
        Args: {
          p_chain_id: string;
        };
        Returns: Json;
      };
      create_branch: {
        Args: {
          p_gym_id: string;
          p_name: string;
          p_address: string;
        };
        Returns: string;
      };
      create_chain: {
        Args: {
          p_gym_id: string;
          p_name: string;
        };
        Returns: string;
      };
      create_gym: {
        Args: {
          p_name: string;
          p_slug: string;
          p_branch_name: string;
          p_timezone?: string;
        };
        Returns: string;
      };
      create_gym_member: {
        Args: {
          p_gym_id: string;
          p_display_name: string;
          p_phone_encrypted?: string;
          p_phone_hmac?: string;
          p_phone_hint?: string;
          p_email_encrypted?: string;
          p_email_hmac?: string;
          p_email_hint?: string;
          p_allow_duplicate?: boolean;
        };
        Returns: Json;
      };
      create_gym_plan: {
        Args: {
          p_gym_id: string;
          p_name: string;
          p_description: string;
          p_period_unit: string;
          p_period_count: number;
          p_billing_anchor: string;
          p_fixed_day: number;
          p_amount: number;
          p_valid_from: string;
        };
        Returns: string;
      };
      create_join_link: {
        Args: {
          p_gym_id: string;
        };
        Returns: string;
      };
      create_member_invite: {
        Args: {
          p_gym_id: string;
          p_gym_member_id: string;
        };
        Returns: string;
      };
      create_membership: {
        Args: {
          p_gym_id: string;
          p_gym_member_id: string;
          p_plan_id: string;
          p_start_date: string;
        };
        Returns: string;
      };
      delete_gym_plan: {
        Args: {
          p_gym_id: string;
          p_plan_id: string;
        };
        Returns: Json;
      };
      delete_my_body_measurement: {
        Args: {
          p_id: string;
        };
        Returns: Json;
      };
      edit_gym_plan: {
        Args: {
          p_gym_id: string;
          p_plan_id: string;
          p_name: string;
          p_description: string;
          p_period_unit: string;
          p_period_count: number;
        };
        Returns: Json;
      };
      end_free_pass: {
        Args: {
          p_gym_id: string;
          p_membership_id: string;
        };
        Returns: Json;
      };
      export_members: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      export_payments: {
        Args: {
          p_gym_id: string;
          p_from: string;
          p_to: string;
        };
        Returns: Json;
      };
      get_chain: {
        Args: {
          p_chain_id: string;
        };
        Returns: Json;
      };
      get_gym_member: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
        };
        Returns: Json;
      };
      get_join_link: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      get_medical_file_path: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
        };
        Returns: string;
      };
      get_my_member_card: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      give_my_body_consent: {
        Args: {
          p_version: number;
        };
        Returns: Json;
      };
      grant_free_pass: {
        Args: {
          p_gym_id: string;
          p_membership_id: string;
          p_from: string;
          p_months: number;
        };
        Returns: string;
      };
      gym_member_avatars: {
        Args: {
          p_gym_id: string;
          p_member_ids: string[];
        };
        Returns: Json;
      };
      import_members_commit: {
        Args: {
          p_gym_id: string;
          p_import_id: string;
          p_rows: Json;
        };
        Returns: Json;
      };
      import_members_preview: {
        Args: {
          p_gym_id: string;
          p_rows: Json;
        };
        Returns: Json;
      };
      invite_chain_staff: {
        Args: {
          p_chain_id: string;
          p_email_sha256: string;
          p_email_hint: string;
          p_role: string;
          p_all_gyms: boolean;
          p_gym_ids?: string[];
        };
        Returns: string;
      };
      invite_gym_to_chain: {
        Args: {
          p_chain_id: string;
          p_slug: string;
        };
        Returns: Json;
      };
      invite_staff: {
        Args: {
          p_gym_id: string;
          p_email_sha256: string;
          p_email_hint: string;
          p_role: string;
        };
        Returns: string;
      };
      issue_checkin_token: {
        Args: {
          p_branch_id: string;
        };
        Returns: Json;
      };
      leave_chain: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      list_at_risk: {
        Args: {
          p_gym_id: string;
          p_days?: number;
        };
        Returns: Json;
      };
      list_debtors: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      log_my_body_measurement: {
        Args: {
          p_payload_encrypted: string;
          p_measured_on?: string;
        };
        Returns: string;
      };
      mark_badges_seen: {
        Args: {
          p_gym_id: string;
          p_ids: string[];
        };
        Returns: Json;
      };
      mark_notifications_read: {
        Args: {
          p_ids?: string[];
        };
        Returns: number;
      };
      member_pending_transfer: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
        };
        Returns: Json;
      };
      move_plan_members: {
        Args: {
          p_gym_id: string;
          p_from_plan_id: string;
          p_to_plan_id: string;
        };
        Returns: Json;
      };
      my_badges: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      my_chain_gym_invites: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      my_chains: {
        Args: never;
        Returns: Json;
      };
      my_gym_access: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      my_gym_chain: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      my_gym_plan: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      my_member_transfers: {
        Args: never;
        Returns: Json;
      };
      my_workspaces: {
        Args: never;
        Returns: Json;
      };
      pause_membership: {
        Args: {
          p_gym_id: string;
          p_membership_id: string;
          p_from: string;
          p_until: string;
        };
        Returns: Json;
      };
      preview_join_link: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      preview_member_invite: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      preview_price_increase: {
        Args: {
          p_gym_id: string;
          p_plan_ids: string[];
          p_percent: number;
          p_valid_from: string;
          p_round_to?: number;
        };
        Returns: Json;
      };
      recent_checkins: {
        Args: {
          p_branch_id: string;
          p_since: string;
        };
        Returns: (Json)[];
      };
      record_medical_clearance: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_issued_on: string;
          p_expires_on: string;
          p_file_path?: string;
        };
        Returns: string;
      };
      redeem_promo_code: {
        Args: {
          p_gym_id: string;
          p_code: string;
        };
        Returns: Json;
      };
      register_payment: {
        Args: {
          p_gym_id: string;
          p_gym_member_id: string;
          p_amount: number;
          p_method: string;
          p_paid_at: string;
          p_idempotency_key: string;
          p_reference?: string;
          p_notes?: string;
        };
        Returns: string;
      };
      remove_gym_from_chain: {
        Args: {
          p_chain_id: string;
          p_gym_id: string;
        };
        Returns: Json;
      };
      rename_chain: {
        Args: {
          p_chain_id: string;
          p_name: string;
        };
        Returns: Json;
      };
      report_summary: {
        Args: {
          p_gym_id: string;
          p_from: string;
          p_to: string;
        };
        Returns: Json;
      };
      request_join: {
        Args: {
          p_token: string;
          p_share_phone: boolean;
        };
        Returns: Json;
      };
      request_join_by_handle: {
        Args: {
          p_slug: string;
          p_share_phone: boolean;
        };
        Returns: Json;
      };
      request_member_transfer: {
        Args: {
          p_from_gym_id: string;
          p_member_id: string;
          p_to_gym_id: string;
          p_staff_declared: boolean;
        };
        Returns: Json;
      };
      resolve_chain_gym_invite: {
        Args: {
          p_invite_id: string;
          p_accept: boolean;
          p_share_level?: string;
        };
        Returns: Json;
      };
      resolve_gym_slug: {
        Args: {
          p_slug: string;
        };
        Returns: string;
      };
      resolve_join_request: {
        Args: {
          p_gym_id: string;
          p_request_id: string;
          p_action: string;
          p_link_member_id?: string;
        };
        Returns: Json;
      };
      resolve_member_transfer: {
        Args: {
          p_transfer_id: string;
          p_accept: boolean;
        };
        Returns: Json;
      };
      reveal_member_contact: {
        Args: {
          p_gym_id: string;
          p_gym_member_id: string;
          p_kind: string;
        };
        Returns: string;
      };
      revenue_projection: {
        Args: {
          p_gym_id: string;
        };
        Returns: Json;
      };
      revoke_chain_staff: {
        Args: {
          p_chain_id: string;
          p_user_id: string;
        };
        Returns: Json;
      };
      revoke_chain_staff_invite: {
        Args: {
          p_invite_id: string;
        };
        Returns: Json;
      };
      revoke_staff: {
        Args: {
          p_gym_id: string;
          p_staff_id: string;
        };
        Returns: Json;
      };
      revoke_staff_invite: {
        Args: {
          p_gym_id: string;
          p_invite_id: string;
        };
        Returns: Json;
      };
      save_push_subscription: {
        Args: {
          p_endpoint: string;
          p_p256dh: string;
          p_auth: string;
        };
        Returns: Json;
      };
      schedule_price_increase: {
        Args: {
          p_gym_id: string;
          p_plan_ids: string[];
          p_percent: number;
          p_valid_from: string;
          p_round_to?: number;
          p_notify?: boolean;
        };
        Returns: Json;
      };
      search_gym_members: {
        Args: {
          p_gym_id: string;
          p_query: string;
          p_phone_hmac: string;
          p_status?: string;
          p_limit?: number;
          p_offset?: number;
          p_filter?: string;
        };
        Returns: Json;
      };
      search_gyms: {
        Args: {
          p_query: string;
        };
        Returns: Json;
      };
      set_auto_rule: {
        Args: {
          p_gym_id: string;
          p_rule: string;
          p_enabled: boolean;
          p_days: number;
          p_message: string;
        };
        Returns: Json;
      };
      set_cash_alert_settings: {
        Args: {
          p_gym_id: string;
          p_void_count: number;
          p_void_days: number;
          p_discount_percent: number;
          p_late_days: number;
        };
        Returns: Json;
      };
      set_chain_share_level: {
        Args: {
          p_gym_id: string;
          p_share_level: string;
        };
        Returns: Json;
      };
      set_chain_staff_access: {
        Args: {
          p_chain_id: string;
          p_user_id: string;
          p_role: string;
          p_all_gyms: boolean;
          p_gym_ids?: string[];
        };
        Returns: Json;
      };
      set_gym_handle: {
        Args: {
          p_gym_id: string;
          p_handle: string;
        };
        Returns: string;
      };
      set_gym_logo: {
        Args: {
          p_gym_id: string;
          p_path: string;
        };
        Returns: string;
      };
      set_gym_member_email: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_enc: string;
          p_hmac: string;
          p_hint: string;
          p_allow_duplicate?: boolean;
        };
        Returns: Json;
      };
      set_gym_member_phone: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_enc: string;
          p_hmac: string;
          p_hint: string;
          p_allow_duplicate?: boolean;
        };
        Returns: Json;
      };
      set_member_number: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_number: number;
          p_reason: string;
        };
        Returns: Json;
      };
      set_my_avatar: {
        Args: {
          p_path: string;
        };
        Returns: string;
      };
      set_my_body_reminder: {
        Args: {
          p_months: number;
        };
        Returns: Json;
      };
      set_my_body_sex: {
        Args: {
          p_sex_encrypted: string;
        };
        Returns: Json;
      };
      set_my_phone: {
        Args: {
          p_encrypted: string;
          p_hmac: string;
          p_hint: string;
        };
        Returns: Json;
      };
      set_notification_preferences: {
        Args: {
          p_email_enabled: boolean;
          p_push_enabled: boolean;
          p_motivation_enabled: boolean;
        };
        Returns: Json;
      };
      set_owner_report_frequency: {
        Args: {
          p_gym_id: string;
          p_frequency: string;
        };
        Returns: Json;
      };
      set_owner_report_subscription: {
        Args: {
          p_gym_id: string;
          p_enabled: boolean;
        };
        Returns: Json;
      };
      set_plan_price: {
        Args: {
          p_gym_id: string;
          p_plan_id: string;
          p_amount: number;
          p_valid_from: string;
        };
        Returns: string;
      };
      svc_claim_deliveries: {
        Args: {
          p_limit?: number;
        };
        Returns: (Database["public"]["Tables"]["notification_deliveries"]["Row"])[];
      };
      svc_complete_delivery: {
        Args: {
          p_id: string;
          p_status: string;
          p_provider_message_id?: string;
          p_error?: string;
        };
        Returns: Json;
      };
      unarchive_gym_member: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
        };
        Returns: Json;
      };
      update_branch: {
        Args: {
          p_branch_id: string;
          p_name: string;
          p_address: string;
          p_active: boolean;
        };
        Returns: Json;
      };
      update_gym: {
        Args: {
          p_gym_id: string;
          p_name: string;
          p_payment_instructions: string;
        };
        Returns: Json;
      };
      update_gym_member_name: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
          p_display_name: string;
        };
        Returns: Json;
      };
      update_gym_plan: {
        Args: {
          p_gym_id: string;
          p_plan_id: string;
          p_name: string;
          p_description: string;
          p_active: boolean;
        };
        Returns: Json;
      };
      update_gym_public_profile: {
        Args: {
          p_gym_id: string;
          p_city: string;
          p_listed: boolean;
          p_join_from_search: boolean;
        };
        Returns: Json;
      };
      update_gym_settings: {
        Args: {
          p_gym_id: string;
          p_grace_days: number;
          p_due_soon_days: number;
          p_invoice_lead_days: number;
          p_late_fee_type: string;
          p_late_fee_value: number;
          p_late_fee_after_days: number;
          p_inactivity_alert_days: number;
        };
        Returns: Json;
      };
      upsert_my_profile: {
        Args: {
          p_display_name: string;
          p_adult_declared: boolean;
          p_terms_version: string;
          p_privacy_version: string;
        };
        Returns: Json;
      };
      verify_member_phone_in_person: {
        Args: {
          p_gym_id: string;
          p_member_id: string;
        };
        Returns: Json;
      };
      void_invoice: {
        Args: {
          p_gym_id: string;
          p_invoice_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      void_payment: {
        Args: {
          p_gym_id: string;
          p_payment_id: string;
          p_reason: string;
        };
        Returns: Json;
      };
      withdraw_my_body_consent: {
        Args: never;
        Returns: Json;
      };
    };
    Enums: {

    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
