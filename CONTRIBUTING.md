# Contributing

You do not need to know the whole project to make it better. A clearer sentence
in a lesson helps every student who reads it after you.

## What would help most

- **Show us where the simulator is wrong.** Type the same command here and on a real
  ROS 2. If the answers differ, open an issue with both of them. [FIDELITY.md](docs/FIDELITY.md)
  tells what we have compared already.
- **Tell us where you got stuck.** Name the level and the step, and say what
  you expected. This is not a silly report. It is the best one there is.
- **Fix or write a text.** See below.
- **Try it on a phone or a tablet**, and say what is broken.

## How a change gets in

Everybody may read this code. Nobody except the owner can change it directly. So you
change a copy of your own and propose it:

1. Press **Fork** on GitHub. Now you have your own copy.
2. Change something there, and save it to a branch.
3. Press **Contribute, Open pull request**. The tests run by themselves.
4. The owner reads it, asks or says yes. Only then does it become part of the site.

You keep the credit: your name stays in the history of the project. The fork is there for
this purpose. The [licence](LICENSE) does not allow another website made from it.

## See your change

```sh
node serve.mjs
```

Open http://localhost:4310, change a file, and reload the page. There is no
build step.

## Change a level

Levels are the Markdown files in `site/js/content/`: `l.md` is Linux, `p.md`
Python, `a.md` topics, and so on. A few lines begin with `@`:

```
## Drive with the keys
Text for the learner.
@run 2 ros2 run turtlesim turtle_teleop_key
@do Drive the turtle somewhere else.
@hint Click into terminal 2 first.
```

The top of `site/js/content/parse.js` explains all of them. The check for a step
is one line in the `.js` file with the same name. For example,
`(s) => s.ran(/ros2 node list/)` passes when the learner has run that command.

## Change or write an explanation

They are in `site/js/content/concepts/`, one file for each group. The format is
explained in the middle of `site/js/content/concepts.js`. A page has a picture,
a text, a demo that runs, a part that goes deeper, a question, and links.

## Write a broken robot

A fault is a function of a number. It builds a robot, breaks one thing, and says what the
owner of the robot would complain about, never what the cause is. All of them are in
`site/js/content/drills.js`. Every fault needs a solution that works for every number.

## Write a challenge

A challenge is a job that can be measured: a time, a distance, a number of
bytes. The text, the first program and a solution that wins gold are in
`site/js/content/challenges.md`, the referee is a short function in
`site/js/content/judges.js`. The first program must work, but badly. The
solution must win gold with every random number, not only with a lucky one.

## Add an error message

`site/js/content/errors.js` is a plain list: how to recognise the message, what
it means, and what helps. If a message has cost you an evening, it belongs in
there.

## Before you send it

You need Node 24 or newer.

```sh
npm ci
npx prettier --write .    # the tests check the form of the code too
npm test
```

This plays every level and every challenge. While you work, run only the part that you changed:

```sh
node tests/levels.mjs c2
node tests/concepts.mjs qos
node tests/challenges.mjs race
```

The level test plays each step twice: once properly, and once by only printing
the right words. The second way must fail. So it finds a step that can no longer
be solved, and one that solves itself.

If your change makes the simulator behave differently from the real ROS 2, the real
ROS 2 is right.

## How we write

- Short sentences and common words. For many readers English is a second
  language.
- One new idea in each step. Details go under `@deep`, where they do not get in
  the way.
- Let people do something first, then explain it.
- Never fake an answer. What a command prints comes from the state of the
  simulated robot.
- If you state a fact, look it up in the official documentation, and link it.
  If the versions of ROS 2 differ, say which one you mean.

## Licence

You keep the rights to what you contribute, and you allow Sai Sumedh P
to use, change and publish it, also under another licence. The [licence](LICENSE)
says the same. Only send work that you may share. Code or files by
others need an entry in `site/vendor/LICENSES.txt`.
