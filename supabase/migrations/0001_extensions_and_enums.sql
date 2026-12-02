-- ============================================================================
-- EduCore IMS — Migration 0001: Extensions and Core Domain Enums
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Dedicated schema for internal security/RLS helper functions
CREATE SCHEMA IF NOT EXISTS app_security;

-- Institution lifecycle status
CREATE TYPE institution_status AS ENUM (
  'pending_approval',
  'onboarding',
  'active',
  'suspended',
  'deactivated'
);

-- Education model / institutional tier
CREATE TYPE education_model_type AS ENUM (
  'tvet',
  'university',
  'secondary',
  'primary',
  'mixed'
);

-- Membership status
CREATE TYPE membership_status AS ENUM (
  'invited',
  'active',
  'suspended',
  'revoked'
);

-- Subscription status
CREATE TYPE subscription_status AS ENUM (
  'trial',
  'active',
  'grace_period',
  'expired',
  'suspended',
  'cancelled'
);

-- Programme academic levels (TVET first, extensible to all levels)
CREATE TYPE programme_level AS ENUM (
  'artisan',
  'craft',
  'certificate',
  'diploma',
  'higher_diploma',
  'undergraduate',
  'postgraduate',
  'secondary_cbc',
  'primary_cbc',
  'short_course'
);

-- Application workflow status
CREATE TYPE application_status AS ENUM (
  'draft',
  'submitted',
  'under_verification',
  'departmental_review',
  'waitlisted',
  'approved',
  'rejected',
  'enrolled',
  'withdrawn'
);

-- Student lifecycle status
CREATE TYPE student_status AS ENUM (
  'applicant',
  'admitted',
  'active',
  'deferred',
  'suspended',
  'withdrawn',
  'completed',
  'graduated'
);

-- CBET assessment outcome (distinct from numerical grading)
CREATE TYPE cbet_outcome AS ENUM (
  'not_assessed',
  'in_progress',
  'not_yet_competent',
  'competent'
);

-- Exam result approval workflow status
CREATE TYPE result_approval_status AS ENUM (
  'draft',
  'submitted',
  'moderated',
  'approved',
  'published',
  'archived'
);

-- Payment transaction status
CREATE TYPE payment_tx_status AS ENUM (
  'initiated',
  'pending',
  'completed',
  'failed',
  'reversed',
  'cancelled'
);

-- Clearance department status
CREATE TYPE clearance_status AS ENUM (
  'pending',
  'in_review',
  'cleared',
  'rejected'
);

-- Notification delivery status
CREATE TYPE notification_delivery_status AS ENUM (
  'queued',
  'processing',
  'sent',
  'delivered',
  'failed'
);
