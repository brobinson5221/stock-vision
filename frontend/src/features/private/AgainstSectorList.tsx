import { againstSector, MINIMUM_MOVE, type Group } from "./againstSector";
import { formatDay, formatTime } from "./market";
import type { TodayProps } from "./TodayPanel";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});

function Table({ id, title, group: { total, stocks } }: { id: string; title: string; group: Group }) {
  if (total === 0) return <p>No stock is {title.toLowerCase()}.</p>;
  return (
    <div>
      <h3 id={id}>{title} ({stocks.length < total ? `${stocks.length} of ${total}` : total})</h3>
      <div className="table-scroll highs-scroll" tabIndex={0} role="region" aria-labelledby={id}>
        <table aria-labelledby={id}>
          <thead>
            <tr>
              {["Symbol", "Since last close", "Sector median", "Price", "Sector"].map((name, index) => (
                <th key={name} scope="col" className={index && index < 4 ? "numeric" : undefined}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stocks.map(({ row, change, sector }) => (
              <tr key={row.symbol}>
                <th scope="row">{row.symbol}</th>
                <td className={`numeric ${change > 0 ? "gain" : "loss"}`}>{percent.format(change)}%</td>
                <td className={`numeric ${sector > 0 ? "gain" : "loss"}`}>{percent.format(sector)}%</td>
                <td className="numeric">
                  {usd.format(row.price!)}
                </td>
                <td>{row.sector}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function AgainstSectorList({ rows, baselines, snapshot }: TodayProps) {
  const found = againstSector(rows, baselines, snapshot);
  if ("reason" in found) return <p role="status">{found.reason}</p>;
  return (
    <>
      <p>
        Stocks that have moved at least {MINIMUM_MOVE}% one way while their sector’s typical (median) stock has moved
        at least {MINIMUM_MOVE}% the other way. Both are measured as of {formatTime(snapshot!.cutoff)}, since the last close,{" "}
        {formatDay(found.close.session_date)} {formatTime(found.close.cutoff)}. Furthest apart first.
      </p>
      <Table id="against-up" title="Up while the sector is down" group={found.up} />
      <Table id="against-down" title="Down while the sector is up" group={found.down} />
    </>
  );
}
