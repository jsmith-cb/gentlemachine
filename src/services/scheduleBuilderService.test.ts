import {describe,expect,it} from "vitest";
import {duplicateDayToDates,duplicateShiftToDate,duplicateWeekToWeek} from "./scheduleBuilderService";
const shifts=[{id:"a",employeeId:"e",date:"2026-11-02",start:"10:30",end:"15:30"},{id:"b",employeeId:"f",date:"2026-11-03",start:"12:00",end:"17:00"}];
describe("schedule builder duplication",()=>{
 it("duplicates a shift without changing its source",()=>{const result=duplicateShiftToDate(shifts,"a","2026-11-04",()=>"copy");expect(result).toContainEqual({...shifts[0],id:"copy",date:"2026-11-04"});expect(result[0]).toEqual(shifts[0]);});
 it("duplicates a complete day to each selected date",()=>{let n=0;const result=duplicateDayToDates(shifts,"2026-11-02",["2026-11-04","2026-11-05"],()=>`copy-${++n}`);expect(result.filter(s=>s.employeeId==="e")).toHaveLength(3);});
 it("preserves weekday offsets while duplicating a week",()=>{let n=0;const result=duplicateWeekToWeek(shifts,"2026-11-02","2026-11-09",()=>`copy-${++n}`);expect(result).toEqual(expect.arrayContaining([expect.objectContaining({date:"2026-11-09"}),expect.objectContaining({date:"2026-11-10"})]));});
});
