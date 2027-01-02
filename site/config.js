// Settings of this copy of the site. It works as it is, also without a database.
// The first part lets people sign in and find their progress on every device. The
// rules of that database are in supabase/schema.sql.
export const CONFIG = {
  runtimeBase: '', // Optional HTTPS directory containing vendor/{pyodide,clang,mujoco}. Empty uses this site.
  classes: true, // The pages for teachers and their classes. They need the files in supabase/migrations.
  supabase: {
    url: 'https://wthuidnepyxtwhnjxvec.supabase.co', // https://your-project.supabase.co
    key: 'sb_publishable_aKD-so8vOM4r7Lsjgpk4Ig_SDK6LeH9', // the publishable key. It may be public.
    names: true, // a user name and a password. Needs the function supabase/functions/account.
    // The client ID of "Continue with Google". It may be public. There is no secret key for it.
    google: '248169558670-tghat3l6mthsr6qgle9j0p8ld6cgphnp.apps.googleusercontent.com',
    github: false, // true, once "Continue with GitHub" is switched on
  },
  // Counts which pages are opened, without cookies: the code of the site at goatcounter.com. Empty counts nothing.
  counter: 'nodetorobot',
  // Whose servers deliver this copy, and what they keep. For the privacy page.
  host: {
    name: 'GitHub',
    privacy:
      'https://docs.github.com/pages/getting-started-with-github-pages/what-is-github-pages#data-collection',
  },
  // Who makes this site. As long as the name is empty, nobody is named.
  developer: {
    name: 'Sai Sumedh P', // as it should appear
    role: 'Robotics and automation engineering student', // below the name
    links: [
      ['GitHub', 'https://github.com/sai-sumedh-p'],
      ['LinkedIn', 'https://www.linkedin.com/in/sai-sumedh-pedarla/'],
      ['Portfolio', 'https://sai-sumedh-p.github.io/portfolio_website/'],
    ],
  },
  ai: 'Claude, an AI by Anthropic. The block editor, the route planner and the dynamics lab began as code by ChatGPT, an AI by OpenAI', // what wrote the code and the texts. The About page says so.
  contact: '', // who runs this copy: an email address, shown on the privacy page
  source: 'https://github.com/sai-sumedh-p/nodetorobot', // where its source code is
  home: 'https://nodetorobot.github.io/', // the original. A copy at another address says so at the top.
};
