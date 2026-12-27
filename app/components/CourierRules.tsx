import { useState, type CSSProperties } from "react";
import { useFetcher } from "react-router";
import "./CourierRules.css";
import {
  ADDRESS_COURIERS,
  ROMANIAN_COUNTIES,
  type CourierRouting,
} from "../lib/courier-routing";

export function CourierRules({ initial }: { initial: CourierRouting }) {
  const [routing, setRouting] = useState(initial);
  const fetcher = useFetcher<{
    ok: boolean;
    message?: string;
    errors?: string[];
  }>();
  return (
    <fetcher.Form
      method="post"
      className="courier-rules"
      style={{ maxWidth: 1120, margin: "20px auto" }}
    >
      <s-section heading="Courier rules">
        <div style={{ display: "grid", gap: 20 }}>
          <p>
            Delivery address in Romania: locality rules take priority over
            county rules. Otherwise the default list is used. Sameday Locker
            stays separate.
          </p>
          <input type="hidden" name="intent" value="saveRules" />
          <input type="hidden" name="routing" value={JSON.stringify(routing)} />
          <div>
            <h3>Default couriers</h3>
            <CourierList
              value={routing.defaults}
              onChange={(defaults) => setRouting({ ...routing, defaults })}
            />
          </div>
          {routing.rules.map((rule, index) => (
            <fieldset
              key={index}
              style={{
                border: "1px solid #dcdfe4",
                borderRadius: 8,
                padding: 16,
              }}
            >
              <legend>Rule {index + 1}</legend>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 16,
                  marginBottom: 16,
                }}
              >
                <label>
                  County
                  <select
                    aria-label={`County for rule ${index + 1}`}
                    style={inputStyle}
                    value={rule.county}
                    onChange={(e) =>
                      setRouting({
                        ...routing,
                        rules: routing.rules.map((r, i) =>
                          i === index ? { ...r, county: e.target.value } : r,
                        ),
                      })
                    }
                  >
                    <option value="">Select county</option>
                    {Object.entries(ROMANIAN_COUNTIES).map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Locality (optional)
                  <input
                    aria-label={`Locality for rule ${index + 1}`}
                    style={inputStyle}
                    maxLength={100}
                    placeholder="All localities"
                    value={rule.locality}
                    onChange={(e) =>
                      setRouting({
                        ...routing,
                        rules: routing.rules.map((r, i) =>
                          i === index ? { ...r, locality: e.target.value } : r,
                        ),
                      })
                    }
                  />
                </label>
              </div>
              <CourierList
                value={rule.couriers}
                onChange={(couriers) =>
                  setRouting({
                    ...routing,
                    rules: routing.rules.map((r, i) =>
                      i === index ? { ...r, couriers } : r,
                    ),
                  })
                }
              />
              <button
                type="button"
                style={{ marginTop: 16 }}
                onClick={() =>
                  setRouting({
                    ...routing,
                    rules: routing.rules.filter((_, i) => i !== index),
                  })
                }
              >
                Delete rule
              </button>
            </fieldset>
          ))}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between" }}>
            <button
              type="button"
              onClick={() =>
                setRouting({
                  ...routing,
                  rules: [
                    ...routing.rules,
                    { county: "", locality: "", couriers: ["bookurier"] },
                  ],
                })
              }
            >
              Add rule
            </button>
            <button type="submit" disabled={fetcher.state !== "idle"}>
              Save rules
            </button>
          </div>
          {fetcher.data && (
            <div role={fetcher.data.ok ? "status" : "alert"}>
              {fetcher.data.ok
                ? fetcher.data.message
                : fetcher.data.errors?.join(" ")}
            </div>
          )}
        </div>
      </s-section>
    </fetcher.Form>
  );
}
function CourierList({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const unused = Object.keys(ADDRESS_COURIERS).filter(
    (key) => !value.includes(key),
  );
  function move(index: number, offset: number) {
    const next = [...value];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange(next);
  }
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {value.map((courier, index) => (
        <div
          key={index}
          style={{ display: "flex", alignItems: "center", gap: 8 }}
        >
          <span>{index + 1}.</span>
          <select
            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
            aria-label={`Courier ${index + 1}`}
            value={courier}
            onChange={(e) =>
              onChange(
                value.map((item, i) => (i === index ? e.target.value : item)),
              )
            }
          >
            {Object.entries(ADDRESS_COURIERS).map(([key, name]) => (
              <option
                key={key}
                value={key}
                disabled={key !== courier && value.includes(key)}
              >
                {name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={`Move courier ${index + 1} up`}
            disabled={index === 0}
            onClick={() => move(index, -1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`Move courier ${index + 1} down`}
            disabled={index === value.length - 1}
            onClick={() => move(index, 1)}
          >
            ↓
          </button>
          <button
            type="button"
            disabled={value.length === 1}
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        style={{ justifySelf: "start" }}
        disabled={!unused.length}
        onClick={() => onChange([...value, unused[0]])}
      >
        Add backup courier
      </button>
    </div>
  );
}
const inputStyle: CSSProperties = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  minHeight: 40,
  padding: "8px 12px",
  border: "1px solid #c9cccf",
  borderRadius: 6,
  background: "#fff",
  color: "#202223",
};
