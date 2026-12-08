import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EXAMPLES, EXAMPLE_STEPS } from "../src/lib/scaffold-examples";
import { ExampleStep } from "../src/components/workspace/ExampleGuide";
import assert from "node:assert/strict";

assert.equal(EXAMPLES.length, 3);
assert.equal(EXAMPLE_STEPS.length, 8);
for (const example of EXAMPLES) {
  assert.equal(example.questions.length, 12);
  for (let step = 0; step < 8; step++) {
    const html = renderToStaticMarkup(<ExampleStep example={example} step={step} />);
    assert.ok(html.includes(EXAMPLE_STEPS[step]), `${example.title}: step ${step + 1}`);
    assert.ok(html.includes("가상"), `${example.title}: virtual notice ${step + 1}`);
  }
}
console.log("3 examples × 8 steps rendered successfully");
