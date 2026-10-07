import { getWeekStartDate } from "./hoursService";
import type { Shift } from "../types/planning";

export type ShiftIdFactory = () => string;

function addDays(date:string,days:number):string{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10);}

export function duplicateShiftToDate(shifts:readonly Shift[],shiftId:string,targetDate:string,idFactory:ShiftIdFactory):Shift[]{
 const source=shifts.find(({id})=>id===shiftId);if(!source)return [...shifts];
 return [...shifts,{...source,id:idFactory(),date:targetDate}];
}

export function duplicateDayToDates(shifts:readonly Shift[],sourceDate:string,targetDates:readonly string[],idFactory:ShiftIdFactory):Shift[]{
 const source=shifts.filter(({date})=>date===sourceDate);return [...shifts,...targetDates.filter(date=>date!==sourceDate).flatMap(date=>source.map(shift=>({...shift,id:idFactory(),date})))];
}

export function duplicateWeekToWeek(shifts:readonly Shift[],sourceWeekStart:string,targetWeekStart:string,idFactory:ShiftIdFactory):Shift[]{
 const source=shifts.filter(({date})=>getWeekStartDate(date)===sourceWeekStart);return [...shifts,...source.map(shift=>{const offset=Math.round((Date.parse(`${shift.date}T00:00:00Z`)-Date.parse(`${sourceWeekStart}T00:00:00Z`))/86400000);return{...shift,id:idFactory(),date:addDays(targetWeekStart,offset)};})];
}
