import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Network } from "lucide-react";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listCampuses, type CampusRow } from "../services/institutionService";
import { ActingAppointmentsManager } from "./ActingAppointmentsManager";
import {
  assignTenantMemberOrg,
  listInstitutionOffices,
  listTenantOrgMembers,
  saveInstitutionOffice,
  type InstitutionOffice,
  type InstitutionOfficeType,
  type InstitutionOrgMember,
} from "../services/organizationStructureService";

const OFFICE_TYPES: Array<{ value: InstitutionOfficeType; label: string }> = [
  { value: "executive", label: "Executive" },
  { value: "administration", label: "Administration" },
  { value: "academic", label: "Academic" },
  { value: "finance", label: "Finance" },
  { value: "human_resources", label: "Human Resources" },
  { value: "student_services", label: "Student Services" },
  { value: "operations", label: "Operations" },
  { value: "other", label: "Other" },
];

export function OrganizationStructureManager({ tenantId }: { tenantId: string }) {
  const queryClient = useQueryClient();
  const [officeId, setOfficeId] = useState<string | null>(null);
  const [officeCode, setOfficeCode] = useState("");
  const [officeName, setOfficeName] = useState("");
  const [officeType, setOfficeType] = useState<InstitutionOfficeType>("other");
  const [officeDescription, setOfficeDescription] = useState("");
  const [parentOfficeId, setParentOfficeId] = useState("");
  const [campusId, setCampusId] = useState("");
  const [selectedMembershipId, setSelectedMembershipId] = useState("");
  const [assignedOfficeId, setAssignedOfficeId] = useState("");
  const [supervisorMembershipId, setSupervisorMembershipId] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const officesQuery = useQuery({
    queryKey: ["institution-offices", tenantId],
    queryFn: () => listInstitutionOffices(tenantId),
    enabled: Boolean(tenantId),
  });
  const membersQuery = useQuery({
    queryKey: ["tenant-org-members", tenantId],
    queryFn: () => listTenantOrgMembers(tenantId),
    enabled: Boolean(tenantId),
  });
  const campusesQuery = useQuery({
    queryKey: ["campuses", tenantId],
    queryFn: () => listCampuses(tenantId),
    enabled: Boolean(tenantId),
  });

  const selectedMember = membersQuery.data?.find((member) => member.membership_id === selectedMembershipId);

  useEffect(() => {
    if (!selectedMembershipId && membersQuery.data?.length) {
      setSelectedMembershipId(membersQuery.data[0].membership_id);
      return;
    }
    setAssignedOfficeId(selectedMember?.office_id ?? "");
    setSupervisorMembershipId(selectedMember?.reports_to_membership_id ?? "");
  }, [selectedMembershipId, selectedMember?.office_id, selectedMember?.reports_to_membership_id, membersQuery.data]);

  const refreshOrgData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["institution-offices", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["tenant-org-members", tenantId] }),
    ]);
  };

  const officeMutation = useMutation({
    mutationFn: () =>
      saveInstitutionOffice({
        tenantId,
        officeId,
        code: officeCode,
        name: officeName,
        officeType,
        description: officeDescription,
        parentOfficeId: parentOfficeId || null,
        campusId: campusId || null,
      }),
    onSuccess: async () => {
      setFeedback(officeId ? "Office updated." : "Office created.");
      setOfficeId(null);
      setOfficeCode("");
      setOfficeName("");
      setOfficeType("other");
      setOfficeDescription("");
      setParentOfficeId("");
      setCampusId("");
      await refreshOrgData();
    },
  });

  const assignmentMutation = useMutation({
    mutationFn: (assignment: { officeId: string | null; reportsToMembershipId: string | null }) =>
      assignTenantMemberOrg({
        tenantId,
        membershipId: selectedMembershipId,
        ...assignment,
      }),
    onSuccess: async () => {
      setFeedback("Office and reporting assignment saved.");
      await queryClient.invalidateQueries({ queryKey: ["tenant-org-members", tenantId] });
    },
  });

  const editOffice = (office: InstitutionOffice) => {
    setOfficeId(office.office_id);
    setOfficeCode(office.code);
    setOfficeName(office.name);
    setOfficeType(office.office_type);
    setOfficeDescription(office.description ?? "");
    setParentOfficeId(office.parent_office_id ?? "");
    setCampusId(office.campus_id ?? "");
    setFeedback(null);
  };

  const officeColumns: ColumnDef<InstitutionOffice>[] = [
    { key: "code", header: "Code", render: (office) => <span className="font-mono">{office.code}</span> },
    { key: "office", header: "Office", render: (office) => office.name },
    { key: "parent", header: "Reports to office", render: (office) => office.parent_office_name ?? "Top level" },
    { key: "campus", header: "Campus", render: (office) => office.campus_name ?? "All campuses" },
    {
      key: "edit",
      header: "Actions",
      render: (office) => (
        <Button type="button" size="sm" variant="outline" onClick={() => editOffice(office)}>
          Edit
        </Button>
      ),
    },
  ];

  const queryError = officesQuery.error ?? membersQuery.error ?? campusesQuery.error;

  return (
    <div className="space-y-5">
      {feedback && <SuccessBanner message={feedback} />}
      {queryError && (
        <ErrorState
          error={queryError instanceof Error ? queryError.message : "Could not load the institution organization structure."}
        />
      )}
      {(officeMutation.error || assignmentMutation.error) && (
        <ErrorState
          error={
            officeMutation.error instanceof Error
              ? officeMutation.error.message
              : assignmentMutation.error instanceof Error
                ? assignmentMutation.error.message
                : "Could not save the organization structure."
          }
        />
      )}
      {(officesQuery.isLoading || membersQuery.isLoading || campusesQuery.isLoading) ? (
        <LoadingState message="Loading offices and reporting structure..." />
      ) : (
        <>
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Building2 className="h-4 w-4" /> Offices &amp; reporting units</CardTitle>
              <CardDescription>Create a nested office structure and optionally associate each office with a campus.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setFeedback(null);
                  officeMutation.mutate();
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="org-office-code">Office code</Label>
                  <Input id="org-office-code" required minLength={2} maxLength={24} value={officeCode} onChange={(event) => setOfficeCode(event.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="org-office-name">Office name</Label>
                  <Input id="org-office-name" required maxLength={120} value={officeName} onChange={(event) => setOfficeName(event.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="org-office-type">Office type</Label>
                  <Select id="org-office-type" value={officeType} onChange={(event) => setOfficeType(event.target.value as InstitutionOfficeType)}>
                    {OFFICE_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="org-office-parent">Parent office</Label>
                  <Select id="org-office-parent" value={parentOfficeId} onChange={(event) => setParentOfficeId(event.target.value)}>
                    <option value="">No parent</option>
                    {(officesQuery.data ?? [])
                      .filter((office) => office.is_active && office.office_id !== officeId)
                      .map((office) => <option key={office.office_id} value={office.office_id}>{office.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="org-office-campus">Campus (optional)</Label>
                  <Select id="org-office-campus" value={campusId} onChange={(event) => setCampusId(event.target.value)}>
                    <option value="">All campuses</option>
                    {(campusesQuery.data ?? []).filter((campus) => campus.is_active).map((campus: CampusRow) => (
                      <option key={campus.id} value={campus.id}>{campus.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="org-office-description">Description (optional)</Label>
                  <Input id="org-office-description" maxLength={500} value={officeDescription} onChange={(event) => setOfficeDescription(event.target.value)} />
                </div>
                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" disabled={officeMutation.isPending}>
                    {officeMutation.isPending ? "Saving..." : officeId ? "Save Office" : "Create Office"}
                  </Button>
                  {officeId && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setOfficeId(null);
                        setOfficeCode("");
                        setOfficeName("");
                        setOfficeType("other");
                        setOfficeDescription("");
                        setParentOfficeId("");
                        setCampusId("");
                      }}
                    >
                      Cancel edit
                    </Button>
                  )}
                </div>
              </form>
              <DataTable
                data={officesQuery.data ?? []}
                columns={officeColumns}
                searchPlaceholder="Search offices..."
                searchFilter={(office, query) => `${office.code} ${office.name} ${office.parent_office_name ?? ""}`.toLowerCase().includes(query)}
                emptyMessage="No institution offices have been created."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Network className="h-4 w-4" /> Staff reporting lines</CardTitle>
              <CardDescription>Assign staff to an office and select their direct supervisor. Reporting cycles are rejected by the server.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <Label htmlFor="org-member">Staff member</Label>
                <Select
                  id="org-member"
                  value={selectedMembershipId}
                  onChange={(event) => {
                    setSelectedMembershipId(event.target.value);
                    setFeedback(null);
                  }}
                >
                  <option value="">Select a staff member</option>
                  {(membersQuery.data ?? []).map((member) => (
                    <option key={member.membership_id} value={member.membership_id}>
                      {member.full_name} — {member.role_name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="org-member-office">Office</Label>
                <Select id="org-member-office" value={assignedOfficeId} onChange={(event) => setAssignedOfficeId(event.target.value)}>
                  <option value="">No office assigned</option>
                  {(officesQuery.data ?? []).filter((office) => office.is_active).map((office) => (
                    <option key={office.office_id} value={office.office_id}>{office.name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="org-member-supervisor">Reports directly to</Label>
                <Select id="org-member-supervisor" value={supervisorMembershipId} onChange={(event) => setSupervisorMembershipId(event.target.value)}>
                  <option value="">No direct supervisor</option>
                  {(membersQuery.data ?? [])
                    .filter((member) => member.status === "active" && member.membership_id !== selectedMembershipId)
                    .map((member) => (
                      <option key={member.membership_id} value={member.membership_id}>
                        {member.full_name} — {member.role_name}
                      </option>
                    ))}
                </Select>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={!selectedMembershipId || assignmentMutation.isPending}
                  onClick={() => {
                    setFeedback(null);
                    assignmentMutation.mutate({
                      officeId: assignedOfficeId || null,
                      reportsToMembershipId: supervisorMembershipId || null,
                    });
                  }}
                >
                  {assignmentMutation.isPending ? "Saving..." : "Save Reporting Assignment"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!selectedMembershipId || assignmentMutation.isPending || (!selectedMember?.office_id && !selectedMember?.reports_to_membership_id)}
                  onClick={() => {
                    setFeedback(null);
                    setAssignedOfficeId("");
                    setSupervisorMembershipId("");
                    assignmentMutation.mutate({ officeId: null, reportsToMembershipId: null });
                  }}
                >
                  Clear Assignment
                </Button>
              </div>
              <DataTable
                data={membersQuery.data ?? []}
                columns={[
                  { key: "member", header: "Staff member", render: (member: InstitutionOrgMember) => member.full_name },
                  { key: "office", header: "Office", render: (member: InstitutionOrgMember) => member.office_name ?? "—" },
                  { key: "supervisor", header: "Reports to", render: (member: InstitutionOrgMember) => member.reports_to_name ?? "—" },
                ]}
                searchPlaceholder="Search staff..."
                searchFilter={(member, query) => `${member.full_name} ${member.email} ${member.role_name}`.toLowerCase().includes(query)}
                emptyMessage="No active or invited staff memberships are available."
              />
            </CardContent>
          </Card>
        </div>
        <ActingAppointmentsManager
          tenantId={tenantId}
          offices={officesQuery.data ?? []}
          members={membersQuery.data ?? []}
        />
        </>
      )}
    </div>
  );
}
