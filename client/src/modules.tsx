import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
export const pages: [string, string, LucideIcon, ComponentType][] = [];
import { MarketHome, Data } from "./marketUI";
import { ChartCandlestick, Database } from "lucide-react";
pages.push(
  ["market", "Рынок", ChartCandlestick, MarketHome],
  ["data", "Данные", Database, Data],
);
import { Strategy } from "./strategy";
import { Layers } from "lucide-react";
pages.splice(1, 0, ["strategy", "Стратегии", Layers, Strategy]);
import { Scanner, Volatility } from "./scan";
import { ScanLine, ChartSpline } from "lucide-react";
pages.splice(
  2,
  0,
  ["scan", "Сканер", ScanLine, Scanner],
  ["vol", "IV и HV", ChartSpline, Volatility],
);
import { Portfolio } from "./paper";
import { BriefcaseBusiness } from "lucide-react";
pages.splice(4, 0, ["paper", "Портфель", BriefcaseBusiness, Portfolio]);
import { Lab } from "./lab";
import { FlaskConical } from "lucide-react";
pages.splice(5, 0, ["research", "Бэктест", FlaskConical, Lab]);
import { Flows } from "./flows";
import { Landmark } from "lucide-react";
pages.splice(6, 0, ["flows", "Участники", Landmark, Flows]);
import { Robot } from "./robot";
import { Bot } from "lucide-react";
pages.splice(7, 0, ["robot", "Алгоритмы", Bot, Robot]);
import { Overview } from "./overview";
import { LayoutDashboard } from "lucide-react";
pages.splice(1, 0, ["overview", "Обзор", LayoutDashboard, Overview]);
