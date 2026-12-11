import test from "node:test";
import { cases } from "../workbook/cases.mjs";
import * as solutions from "../workbook/solutions.mjs";
for (const [stage, check] of Object.entries(cases))
  test(`workbook reference satisfies ${stage} acceptance`, () => check(solutions[stage]));
