import assert from "node:assert/strict";
import test from "node:test";
import {
  headteacherRemarkForAverage,
  isGeneratedHeadteacherRemark,
  reportAverage,
} from "./headteacher-remarks";

test("headteacher remarks follow the existing report score bands", () => {
  assert.match(headteacherRemarkForAverage(80), /^Excellent performance/);
  assert.match(headteacherRemarkForAverage(68), /^Very good performance/);
  assert.match(headteacherRemarkForAverage(54), /^Good progress/);
  assert.match(headteacherRemarkForAverage(40), /^You are making progress/);
  assert.match(headteacherRemarkForAverage(39.9), /^You need to work harder/);
  assert.equal(headteacherRemarkForAverage(null), "");
});

test("report average uses available numeric subject scores only", () => {
  assert.equal(
    reportAverage([{ total_score: "70" }, { total_score: null }, { total_score: 80 }]),
    75,
  );
  assert.equal(reportAverage([{ total_score: null }]), null);
});

test("generated remarks can be refreshed without treating edited text as generated", () => {
  assert.equal(
    isGeneratedHeadteacherRemark(headteacherRemarkForAverage(90)),
    true,
  );
  assert.equal(isGeneratedHeadteacherRemark("A manually written comment."), false);
});
