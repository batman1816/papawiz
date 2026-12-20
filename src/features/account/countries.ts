/** ISO 3166-1 alpha-2 codes for inhabited places (profiles.country_code must be two capital letters). */
const CODES = (
  "AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM " +
  "FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE " +
  "JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN " +
  "MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS " +
  "PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK " +
  "TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

export const COUNTRY_CODES: ReadonlySet<string> = new Set(CODES);

/** Where most PapaWiz users are, shown first. */
const TOP = ["BD", "IN", "PK", "NP", "LK", "AE", "SA", "QA", "KW", "OM", "BH", "MY", "SG", "GB", "US", "CA", "AU"];

export type CountryOption = { code: string; name: string };

/** Country options for a <select>: common ones first, then A to Z. Build on the server. */
export function countryOptions(): { top: CountryOption[]; rest: CountryOption[] } {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    names = null;
  }
  const name = (code: string) => names?.of(code) ?? code;
  const top = TOP.map((code) => ({ code, name: name(code) }));
  const rest = CODES.filter((c) => !TOP.includes(c))
    .map((code) => ({ code, name: name(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  return { top, rest };
}
