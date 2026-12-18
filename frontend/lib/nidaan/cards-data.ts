// The card data, for server components only: importing it into a client component
// would ship all of it to the browser.
import raw from "@/data/cards.json";
import type { Cards } from "./cards";

export const CARDS = raw as unknown as Cards;
