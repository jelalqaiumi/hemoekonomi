// CHECK-uttrycken för datum och månader i schemat. Står här, och inte i db.js,
// så att både db.js och migreringsstegen kan importera dem utan ett importvarv.
export const DATE_CHECK = "~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'";
export const MONTH_CHECK = "~ '^[0-9]{4}-[0-9]{2}$'";
