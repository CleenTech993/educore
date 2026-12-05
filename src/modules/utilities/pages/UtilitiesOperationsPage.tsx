import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Droplets, Gauge, ReceiptText, TrendingUp } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import {
  createUtilityMeter,
  createUtilityProvider,
  getUtilitiesDashboard,
  recordUtilityBill,
  recordUtilityReading,
} from "../services/utilitiesOperationsService";

export interface UtilitiesOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The utilities operation failed.";
}

export function UtilitiesOperationsPage({ tenantId, canManage }: UtilitiesOperationsPageProps) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [providerName, setProviderName] = useState("");
  const [serviceType, setServiceType] = useState("electricity");
  const [accountReference, setAccountReference] = useState("");
  const [providerId, setProviderId] = useState("");
  const [meterNumber, setMeterNumber] = useState("");
  const [meterUnit, setMeterUnit] = useState("kWh");
  const [meterMultiplier, setMeterMultiplier] = useState("1");
  const [meterId, setMeterId] = useState("");
  const [readingDate, setReadingDate] = useState("");
  const [readingValue, setReadingValue] = useState("");
  const [billReference, setBillReference] = useState("");
  const [billPeriodStart, setBillPeriodStart] = useState("");
  const [billPeriodEnd, setBillPeriodEnd] = useState("");
  const [billAmount, setBillAmount] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["utilities-dashboard", tenantId],
    queryFn: () => getUtilitiesDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const runAction = async (action: () => Promise<unknown>, message: string) => {
    setPending(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(message);
    } catch (error) {
      setErrorMessage(messageFromError(error));
    } finally {
      setPending(false);
    }
  };
  const serviceName = (id: string) => dashboard?.providers.find((provider) => provider.id === id)?.service_type ?? "Utility";
  const providerNameFor = (id: string) => dashboard?.providers.find((provider) => provider.id === id)?.provider_name ?? "Unknown provider";
  const meterName = (id: string) => dashboard?.meters.find((meter) => meter.id === id)?.meter_number ?? "—";

  return (
    <div className="space-y-6">
      <header><h1 className="text-xl font-bold">Utilities & Consumption</h1>
        <p className="text-sm text-slate-500">Maintain providers, meters, chronological readings, utility bills and consumption trends. Bill records do not post to accounting.</p></header>
      {errorMessage && <ErrorState error={errorMessage} />}
      {feedback && <SuccessBanner message={feedback} />}
      {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
      {dashboardQuery.isLoading ? <LoadingState message="Loading utility records..." /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard title="Providers" value={dashboard?.providers.length ?? 0} icon={<Droplets className="h-4 w-4" />} />
            <KpiCard title="Active Meters" value={dashboard?.meters.filter((meter) => meter.is_active).length ?? 0} icon={<Gauge className="h-4 w-4" />} />
            <KpiCard title="Meter Readings" value={dashboard?.readings.length ?? 0} icon={<TrendingUp className="h-4 w-4" />} />
            <KpiCard title="Bills Recorded" value={dashboard?.bills.length ?? 0} icon={<ReceiptText className="h-4 w-4" />} />
          </div>
          {canManage && <Card><CardHeader><CardTitle>Register provider and meter</CardTitle><CardDescription>Meter records retain units and multipliers for consumption calculation.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                event.preventDefault();
                void runAction(() => createUtilityProvider(tenantId, {
                  providerName, serviceType, accountReference, contactDetails: "",
                }), "Utility provider registered.");
                setProviderName("");
              }}>
                <div className="space-y-1"><Label htmlFor="utility-provider">Provider</Label><Input id="utility-provider" value={providerName} onChange={(e) => setProviderName(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="utility-type">Service</Label><Select id="utility-type" value={serviceType} onChange={(e) => setServiceType(e.target.value)}><option value="electricity">Electricity</option><option value="water">Water</option><option value="gas">Gas</option><option value="internet">Internet</option><option value="waste">Waste</option><option value="other">Other</option></Select></div>
                <div className="space-y-1"><Label htmlFor="utility-account">Account reference</Label><Input id="utility-account" value={accountReference} onChange={(e) => setAccountReference(e.target.value)} /></div>
                <Button className="self-end" disabled={pending}>Register provider</Button>
              </form>
              <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                event.preventDefault();
                void runAction(() => createUtilityMeter(tenantId, {
                  providerId, meterNumber, unit: meterUnit, multiplier: Number(meterMultiplier),
                }), "Utility meter registered.");
                setMeterNumber("");
              }}>
                <div className="space-y-1"><Label htmlFor="meter-provider">Provider</Label><Select id="meter-provider" value={providerId} onChange={(e) => setProviderId(e.target.value)} required><option value="">Select provider</option>{(dashboard?.providers ?? []).map((provider) => <option key={provider.id} value={provider.id}>{provider.provider_name}</option>)}</Select></div>
                <div className="space-y-1"><Label htmlFor="meter-number">Meter number</Label><Input id="meter-number" value={meterNumber} onChange={(e) => setMeterNumber(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="meter-unit">Unit</Label><Input id="meter-unit" value={meterUnit} onChange={(e) => setMeterUnit(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="meter-multiplier">Multiplier</Label><Input id="meter-multiplier" type="number" min="0.0001" step="0.0001" value={meterMultiplier} onChange={(e) => setMeterMultiplier(e.target.value)} required /></div>
                <Button className="self-end" disabled={pending || !dashboard?.providers.length}>Register meter</Button>
              </form>
            </CardContent>
          </Card>}
          <Card><CardHeader><CardTitle>Record reading & bill</CardTitle><CardDescription>Readings are monotonic and chronological; consumption is calculated from the last reading times the meter multiplier.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                event.preventDefault();
                void runAction(() => recordUtilityReading(tenantId, {
                  meterId, readingDate, readingValue: Number(readingValue), notes: "",
                }), "Meter reading recorded.");
                setReadingValue("");
              }}>
                <div className="space-y-1"><Label htmlFor="reading-meter">Meter</Label><Select id="reading-meter" value={meterId} onChange={(e) => setMeterId(e.target.value)} required><option value="">Select meter</option>{(dashboard?.meters ?? []).filter((meter) => meter.is_active).map((meter) => <option key={meter.id} value={meter.id}>{meter.meter_number} · {meter.unit}</option>)}</Select></div>
                <div className="space-y-1"><Label htmlFor="reading-date">Reading date</Label><Input id="reading-date" type="date" value={readingDate} onChange={(e) => setReadingDate(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="reading-value">Meter value</Label><Input id="reading-value" type="number" min="0" step="0.0001" value={readingValue} onChange={(e) => setReadingValue(e.target.value)} required /></div>
                <Button className="self-end" disabled={pending || !dashboard?.meters.length}>Save reading</Button>
              </form>
              {canManage && <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                event.preventDefault();
                void runAction(() => recordUtilityBill(tenantId, {
                  providerId, meterId: meterId || null, billReference, periodStart: billPeriodStart,
                  periodEnd: billPeriodEnd, amountKes: Number(billAmount), billedConsumption: null, dueDate: null,
                }), "Utility bill recorded for operational follow-up.");
                setBillReference("");
              }}>
                <div className="space-y-1"><Label htmlFor="bill-provider">Provider</Label><Select id="bill-provider" value={providerId} onChange={(e) => setProviderId(e.target.value)} required><option value="">Select provider</option>{(dashboard?.providers ?? []).map((provider) => <option key={provider.id} value={provider.id}>{provider.provider_name}</option>)}</Select></div>
                <div className="space-y-1"><Label htmlFor="bill-reference">Bill reference</Label><Input id="bill-reference" value={billReference} onChange={(e) => setBillReference(e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="bill-start">Period start</Label><Input id="bill-start" type="date" value={billPeriodStart} onChange={(e) => setBillPeriodStart(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="bill-end">Period end</Label><Input id="bill-end" type="date" value={billPeriodEnd} onChange={(e) => setBillPeriodEnd(e.target.value)} required /></div>
                <div className="space-y-1"><Label htmlFor="bill-amount">Amount (KES)</Label><Input id="bill-amount" type="number" min="0" step="0.01" value={billAmount} onChange={(e) => setBillAmount(e.target.value)} required /></div>
                <Button className="md:col-span-5" disabled={pending || !dashboard?.providers.length}>Record bill</Button>
              </form>}
            </CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Consumption trends</CardTitle><CardDescription>Monthly meter consumption quantities are reported separately from utility bills.</CardDescription></CardHeader>
            <CardContent><DataTable data={dashboard?.monthly_consumption ?? []} columns={[
              { key: "month", header: "Month", render: (row) => row.month },
              { key: "meter", header: "Meter", render: (row) => meterName(row.meter_id) },
              { key: "service", header: "Service", render: (row) => <Badge tone="info">{serviceName(dashboard?.meters.find((meter) => meter.id === row.meter_id)?.provider_id ?? "")}</Badge> },
              { key: "consumption", header: "Consumption", render: (row) => Number(row.consumption).toLocaleString() },
            ]} exportFilename="utility-consumption-trends.csv" /></CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Bills and meter records</CardTitle><CardDescription>Recorded bills are not marked paid or posted automatically.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <DataTable data={dashboard?.bills ?? []} columns={[
                { key: "provider", header: "Provider", render: (bill) => providerNameFor(bill.provider_id) },
                { key: "reference", header: "Reference", render: (bill) => bill.bill_reference ?? "—" },
                { key: "period", header: "Period", render: (bill) => `${bill.period_start} – ${bill.period_end}` },
                { key: "amount", header: "Amount", render: (bill) => formatKes(bill.amount_kes) },
                { key: "status", header: "Register status", render: (bill) => <Badge>{bill.status}</Badge> },
              ]} exportFilename="utility-bills.csv" />
              <DataTable data={dashboard?.readings ?? []} columns={[
                { key: "meter", header: "Meter", render: (reading) => meterName(reading.meter_id) },
                { key: "date", header: "Date", render: (reading) => reading.reading_date },
                { key: "value", header: "Reading", render: (reading) => Number(reading.reading_value).toLocaleString() },
                { key: "consumption", header: "Usage since last reading", render: (reading) => Number(reading.consumption).toLocaleString() },
              ]} exportFilename="utility-meter-readings.csv" />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
