# Security

Did you find a way to harm people who use this site, or to read what belongs to
somebody else? Please do not write it into a public issue. On GitHub, open the tab
**Security** of this project and choose **Report a vulnerability**. Only the owner
sees it.

The site has no server of its own. The parts worth looking at are the rules of the
database in `supabase/schema.sql`, the security headers in `site/_headers`, and
everything that reads files of other people: recordings, robot models, courses and
reports.
