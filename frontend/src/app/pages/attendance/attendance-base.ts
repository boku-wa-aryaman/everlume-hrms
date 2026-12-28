/** The attendance pages are used in both portals; links must stay in the current one. */
export const attendanceBase = (url: string) => (url.startsWith('/hr') ? '/hr/my-attendance' : '/attendance');
