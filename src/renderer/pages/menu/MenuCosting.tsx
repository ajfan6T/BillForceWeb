import { Link } from 'react-router';
import { useQuery } from '../../hooks';
import { DateRangePicker } from '../../components/report';
import { InfoStatus, ReportLayout, useReportRange } from '../reports/common';

/** Recipe cost, margin and food cost % of every dish. */
export function MenuCostingPage() {
  const q = useQuery('menu.costing', undefined);
  return (
    <ReportLayout
      title="Menu costing"
      report={q.data}
      loading={q.loading}
      error={q.error}
      onRetry={q.reload}
      wide
      filters={
        <span className="small muted">
          Costs change as you buy ingredients at new prices. <Link to="/menu">Change recipes</Link>
        </span>
      }
      status={<InfoStatus>A food cost of 25–35% of the price is usual for restaurants; dishes much above that earn little.</InfoStatus>}
      emptyMessage="No dishes on the menu yet."
    />
  );
}

/** Containers, carry bags … taken out of stock by bills in a period, split into dine-in and parcel. */
export function PackagingUsagePage() {
  const [range, setRange] = useReportRange('packagingUsage.range', 'this_month');
  const q = useQuery('menu.packagingUsage', { from: range.from, to: range.to });
  return (
    <ReportLayout
      title="Packaging used"
      report={q.data}
      loading={q.loading}
      error={q.error}
      onRetry={q.reload}
      linkPeriod={range}
      filters={
        <>
          <DateRangePicker value={range} onChange={setRange} />
          <Link to="/menu/packaging" className="small">
            Packaging of dishes →
          </Link>
        </>
      }
      status={<InfoStatus>Taken out of stock when bills are saved: with the dishes (for every order, dine-in only or parcel only) and once per order.</InfoStatus>}
      emptyMessage="No packaging was used in this period."
    />
  );
}
