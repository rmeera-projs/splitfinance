import { useEffect, useState } from "react";
import api from "../api/client";

// Today's exchange rates (GET /api/rates), fetched the first time someone
// picks another currency rather than on every visit to a group.
//
// `loading` is false once there's an answer, even if the answer is "no rates":
// the form then asks for the dollar amount instead.
export function useExchangeRates(wanted) {
  const [rates, setRates] = useState(null);

  useEffect(() => {
    if (!wanted || rates) return undefined;
    let ignore = false;
    api
      .get("/rates")
      .then(({ data }) => {
        if (!ignore) setRates(Array.isArray(data?.rates) ? data.rates : []);
      })
      .catch(() => {
        if (!ignore) setRates([]);
      });
    return () => {
      ignore = true;
    };
  }, [wanted, rates]);

  return {
    loading: wanted && rates === null,
    rateFor: (code) => rates?.find((r) => r.currency === code) ?? null,
  };
}
