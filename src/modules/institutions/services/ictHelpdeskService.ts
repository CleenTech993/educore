import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface IctIncidentCategoryRow {
  id: string;
  category_code: string;
  name: string;
  description: string;
  is_active: boolean;
}

export interface IctStaffRow {
  id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
}

export interface IctAssetRow {
  id: string;
  asset_tag: string;
  asset_type: "computer" | "printer" | "network_equipment" | "mobile_device" | "server" | "other";
  asset_name: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  device_hostname: string;
  ip_address: string | null;
  mac_address: string | null;
  network_segment: string;
  physical_location: string;
  assigned_staff_id: string | null;
  assigned_staff_name: string | null;
  condition: "new" | "good" | "fair" | "poor";
  status: "in_service" | "under_repair" | "retired" | "disposed";
  purchase_date: string | null;
  purchase_cost_kes: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface IctSoftwareLicenseRow {
  id: string;
  product_name: string;
  vendor: string;
  license_type: "subscription" | "perpetual" | "site" | "open_source" | "other";
  total_seats: number;
  assigned_seats: number;
  starts_on: string;
  expires_on: string | null;
  renewal_cost_kes: number | null;
  contract_reference: string;
  status: "active" | "suspended" | "cancelled";
  expiry_state: "active" | "expiring" | "expired" | "suspended" | "cancelled";
  notes: string;
  updated_at: string;
}

export interface IctSupportTicketRow {
  id: string;
  ticket_number: string;
  category_id: string;
  category_name: string;
  requester_staff_id: string;
  requester_name: string;
  subject: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "open" | "assigned" | "in_progress" | "waiting_user" | "resolved" | "closed" | "cancelled";
  assigned_technician_staff_id: string | null;
  technician_name: string | null;
  created_at: string;
  updated_at: string;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  resolution_summary: string | null;
  response_minutes: number | null;
  resolution_minutes: number | null;
}

export interface IctTicketHistoryRow {
  id: string;
  ticket_id: string;
  ticket_number: string;
  old_status: IctSupportTicketRow["status"] | null;
  new_status: IctSupportTicketRow["status"];
  assigned_technician_staff_id: string | null;
  technician_name: string | null;
  note: string;
  actor_user_id: string;
  created_at: string;
}

export interface IctAssetHistoryRow {
  id: string;
  asset_id: string;
  asset_tag: string;
  old_status: IctAssetRow["status"] | null;
  new_status: IctAssetRow["status"];
  old_assigned_staff_id: string | null;
  new_assigned_staff_id: string | null;
  note: string;
  actor_user_id: string;
  created_at: string;
}

export interface IctAssetServiceRow {
  id: string;
  asset_id: string;
  asset_tag: string;
  technician_staff_id: string | null;
  technician_name: string | null;
  service_type: string;
  service_note: string;
  vendor: string;
  cost_kes: number;
  serviced_at: string;
  recorded_by: string;
}

export interface IctHelpdeskDashboard {
  categories: IctIncidentCategoryRow[];
  staff: IctStaffRow[];
  assets: IctAssetRow[];
  licenses: IctSoftwareLicenseRow[];
  tickets: IctSupportTicketRow[];
  ticket_history: IctTicketHistoryRow[];
  asset_history: IctAssetHistoryRow[];
  asset_services: IctAssetServiceRow[];
  metrics: {
    assets_in_service: number;
    assets_under_repair: number;
  };
  ticket_metrics: {
    open_tickets: number;
    urgent_tickets: number;
    avg_response_minutes: number | null;
    avg_resolution_minutes: number | null;
    resolved_last_30d: number;
  };
}

async function ictMutation<T>(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...params,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

async function ictId(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown>
): Promise<string> {
  const id = await ictMutation<unknown>(tenantId, functionName, params);
  if (typeof id !== "string") throw new Error(`${functionName} returned no record ID.`);
  return id;
}

export async function getIctHelpdeskDashboard(tenantId: string): Promise<IctHelpdeskDashboard> {
  const result = await ictMutation<IctHelpdeskDashboard>(tenantId, "get_ict_helpdesk_dashboard");
  if (!result || !Array.isArray(result.categories) || !Array.isArray(result.staff)
      || !Array.isArray(result.assets) || !Array.isArray(result.licenses)
      || !Array.isArray(result.tickets) || !Array.isArray(result.ticket_history)
      || !Array.isArray(result.asset_history) || !Array.isArray(result.asset_services)
      || !result.metrics || !result.ticket_metrics) {
    throw new Error("ICT & Helpdesk dashboard returned an invalid response.");
  }
  return result;
}

export const createIctIncidentCategory = (
  tenantId: string,
  input: { categoryCode: string; name: string; description: string }
) => ictId(tenantId, "create_ict_incident_category", {
  p_category_code: input.categoryCode,
  p_name: input.name,
  p_description: input.description,
});

export const createIctAsset = (
  tenantId: string,
  input: {
    assetTag: string;
    assetType: IctAssetRow["asset_type"];
    assetName: string;
    manufacturer: string;
    model: string;
    serialNumber: string;
    deviceHostname: string;
    ipAddress: string;
    macAddress: string;
    networkSegment: string;
    physicalLocation: string;
    assignedStaffId: string | null;
    condition: IctAssetRow["condition"];
    purchaseDate: string | null;
    purchaseCostKes: number | null;
    notes: string;
  }
) => ictId(tenantId, "create_ict_asset", {
  p_asset_tag: input.assetTag,
  p_asset_type: input.assetType,
  p_asset_name: input.assetName,
  p_manufacturer: input.manufacturer,
  p_model: input.model,
  p_serial_number: input.serialNumber,
  p_device_hostname: input.deviceHostname,
  p_ip_address: input.ipAddress,
  p_mac_address: input.macAddress,
  p_network_segment: input.networkSegment,
  p_physical_location: input.physicalLocation,
  p_assigned_staff_id: input.assignedStaffId,
  p_condition: input.condition,
  p_purchase_date: input.purchaseDate,
  p_purchase_cost_kes: input.purchaseCostKes,
  p_notes: input.notes,
});

export const updateIctAsset = (
  tenantId: string,
  input: {
    assetId: string;
    status: IctAssetRow["status"];
    assignedStaffId: string | null;
    condition: IctAssetRow["condition"];
    note: string;
  }
) => ictMutation<void>(tenantId, "update_ict_asset", {
  p_asset_id: input.assetId,
  p_status: input.status,
  p_assigned_staff_id: input.assignedStaffId,
  p_condition: input.condition,
  p_note: input.note,
});

export const recordIctAssetService = (
  tenantId: string,
  input: {
    assetId: string;
    technicianStaffId: string | null;
    serviceType: string;
    serviceNote: string;
    vendor: string;
    costKes: number;
    servicedAt: string;
  }
) => ictId(tenantId, "record_ict_asset_service", {
  p_asset_id: input.assetId,
  p_technician_staff_id: input.technicianStaffId,
  p_service_type: input.serviceType,
  p_service_note: input.serviceNote,
  p_vendor: input.vendor,
  p_cost_kes: input.costKes,
  p_serviced_at: input.servicedAt,
});

export const createIctSoftwareLicense = (
  tenantId: string,
  input: {
    productName: string;
    vendor: string;
    licenseType: IctSoftwareLicenseRow["license_type"];
    totalSeats: number;
    assignedSeats: number;
    startsOn: string;
    expiresOn: string | null;
    renewalCostKes: number | null;
    contractReference: string;
    notes: string;
  }
) => ictId(tenantId, "create_ict_software_license", {
  p_product_name: input.productName,
  p_vendor: input.vendor,
  p_license_type: input.licenseType,
  p_total_seats: input.totalSeats,
  p_assigned_seats: input.assignedSeats,
  p_starts_on: input.startsOn,
  p_expires_on: input.expiresOn,
  p_renewal_cost_kes: input.renewalCostKes,
  p_contract_reference: input.contractReference,
  p_notes: input.notes,
});

export const updateIctSoftwareLicense = (
  tenantId: string,
  input: {
    licenseId: string;
    totalSeats: number;
    assignedSeats: number;
    startsOn: string;
    expiresOn: string | null;
    renewalCostKes: number | null;
    status: IctSoftwareLicenseRow["status"];
    notes: string;
    reason: string;
  }
) => ictMutation<void>(tenantId, "update_ict_software_license", {
  p_license_id: input.licenseId,
  p_total_seats: input.totalSeats,
  p_assigned_seats: input.assignedSeats,
  p_starts_on: input.startsOn,
  p_expires_on: input.expiresOn,
  p_renewal_cost_kes: input.renewalCostKes,
  p_status: input.status,
  p_notes: input.notes,
  p_reason: input.reason,
});

export const createIctSupportTicket = (
  tenantId: string,
  input: {
    categoryId: string;
    requesterStaffId: string;
    subject: string;
    description: string;
    priority: IctSupportTicketRow["priority"];
  }
) => ictId(tenantId, "create_ict_support_ticket", {
  p_category_id: input.categoryId,
  p_requester_staff_id: input.requesterStaffId,
  p_subject: input.subject,
  p_description: input.description,
  p_priority: input.priority,
});

export const updateIctSupportTicket = (
  tenantId: string,
  input: {
    ticketId: string;
    status: IctSupportTicketRow["status"];
    assignedTechnicianStaffId: string | null;
    note: string;
  }
) => ictMutation<void>(tenantId, "update_ict_support_ticket", {
  p_ticket_id: input.ticketId,
  p_status: input.status,
  p_assigned_technician_staff_id: input.assignedTechnicianStaffId,
  p_note: input.note,
});
