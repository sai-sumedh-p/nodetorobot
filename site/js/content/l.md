# l1

Most robots have no screen and no mouse. Their computer runs Linux, and you talk to it by typing. The place where you type is called a **terminal**. In five minutes it will feel less strange.

## Ask where you are

Look at terminal 1 on the right. The text in front of the cursor is the **prompt**. It tells you three things:

```
kit@laptop:~$
```

You are the user `kit`, on the computer `laptop`, in the folder `~`. The sign `~` is short for your home folder. After the `$` it is your turn.

`pwd` prints the full name of the folder you are in. Type it and press Enter.

@do Type pwd in terminal 1 and press Enter.
@run 1 pwd
@hint Click inside the dark area first, so that your typing goes there.
@deep
`pwd` stands for *print working directory*. "Directory" is the older word for a folder, and you will meet both. The program that reads what you type is called a **shell**. Yours is Bash, the usual one on Ubuntu.
@end

## See what is here

`ls` lists the things in this folder. In the **Folders** view you can see the same things as a picture, with a marker where you are.

@do List what is in your home folder.
@run 1 ls

## See more

Most commands take **options**. They begin with a dash and change what the command does. `ls -l` gives one line for each thing, with details:

```
drwxr-xr-x 4 kit kit 4096 Dec 24 10:11 robot
-rw-r--r-- 1 kit kit  142 Dec 24 10:11 welcome.txt
```

@do List the same things again, with details.
@run 1 ls -l

## Read the line

@ask One line begins with `d`, the other with `-`. What does the `d` mean?
- The file is damaged
- The file was deleted
+ It is a directory, which is a folder
- It is for debugging
@why A `d` stands for directory and a `-` for a plain file. The letters after it say who may read, write and run it. You will use them in {{l4}}.

## Go into a folder

`cd` means *change directory*. Give it the name of a folder, and you are in it. Watch the prompt and the marker in the Folders view.

@do Go into the folder robot and list what is there.
@run 1 cd robot
@run 1 ls
@hint First cd robot, then ls.

## Go back up

Two dots always mean "the folder above this one". So `cd ..` takes one step up. And `cd` with nothing behind it takes you home from anywhere.

@do Go to the folder robot/logs, and from there back to your home folder.
@key 1 cd ~/robot/logs
@key 1 cd
@hint cd logs, then cd

## Take the direct way

You do not have to go step by step. A **path** names a place from the top, with a slash between the folders:

- `/home/kit/robot/config` is a full path. It works from anywhere.
- `~/robot/config` is the same, only shorter.
- `robot/config` begins where you are now.

@do With one single command, go to the folder config inside robot.
@key 1 cd ~/robot/config

## Find what is hidden

Files whose names begin with a dot are left out by `ls`. They usually hold settings. The option `-a` shows **all** of them.

@do Go home and show all files, also the hidden ones.
@key 1 cd
@key 1 ls -a
@hint The option is -a. You can also join options: ls -la
@deep
`.` is this folder and `..` is the one above it. That is why both appear in the list. `.bashrc` runs every time you open a terminal. You will edit it in {{l6}}.
@end

## Let the Tab key type for you

Nobody types long names. Write the beginning, press **Tab**, and the shell completes the rest. If nothing happens, there are several choices: press Tab twice to see them.

Somebody made a folder here with a terrible name.

@do Go into the folder whose name begins with "a_very". Type cd a_v and press Tab.
@solve run 1 cd a_very_long_folder_name_that_nobody_wants_to_type
@hint Type cd a_v, press Tab, then Enter.
@deep
Tab does more than save time. If a name completes, you know that it exists and that you spelled it right. It works for ROS commands, topics and packages too. Two more keys to remember: **arrow up** brings back earlier commands, and **Ctrl+C** gets you out of almost anything.
@end

@recap
- `pwd` where am I, `ls` what is here, `cd` go somewhere
- `ls -l` shows details, `ls -a` shows hidden files
- `~` is your home, `..` is one folder up, `/` separates folders
- **Tab** completes names, **arrow up** repeats commands
@end

# l2

You came back from a test drive. The recordings lie around in your home folder, the notes are in the wrong place, and there is some rubbish. Time to tidy up.

## Make a folder

`mkdir` makes a folder. The name stands for *make directory*.

@do Make a folder called bags.
@run 1 mkdir bags

## Make folders inside folders

`mkdir trip/photos` fails if `trip` does not exist yet. The option `-p` makes every missing folder on the way.

@do Make the folder raw inside photos inside trip, with one command.
@run 1 mkdir -p trip/photos/raw
@hint The path is trip/photos/raw

## Write a line into a file

`echo` prints words. With `>` you send what a command prints into a file instead of to the screen. If the file does not exist, it is made.

```sh
echo "battery: 82" > status.txt
```

`cat` prints a file.

@do Write the line battery: 82 into status.txt, then look at the file.
@run 1 echo "battery: 82" > status.txt
@run 1 cat status.txt

## Add a second line

A single `>` **replaces** everything in the file. Two of them, `>>`, **add** at the end.

@do Add the line wheels: ok to status.txt, so that both lines are there.
@key 1 echo "wheels: ok" >> status.txt
@hint If the first line is gone, you used > instead of >>. Write it again, then add the second line.

## Know the difference

@ask A robot writes its log with `echo "$message" > robot.log`, once a second. What is in the file after an hour?
- 3600 lines
+ Only the last message
- Nothing
- The first message
@why Every `>` empties the file before it writes. The log needs `>>`. Mixing them up is one of the most common ways to lose data in a terminal.

## Copy before you change

Before you edit a file that works, make a copy. `cp` takes the source first and the destination second.

@do Copy nav2.yaml to nav2.yaml.bak
@run 1 cp nav2.yaml nav2.yaml.bak
@deep
To copy a folder with everything in it, add `-r`, for *recursive*: `cp -r bags backup`. In {{l7}} you get to know Git, which keeps every version of your files without `.bak`, `.bak2` and `.bak_final`.
@end

## Move and rename

`mv` moves a file. Renaming is the same thing: you move it to a new name.

```sh
mv old.txt new.txt        # rename
mv status.txt trip        # move into the folder trip
```

@do Rename note1.txt to findings.txt, and move it into the folder trip.
@key 1 mv note1.txt findings.txt
@key 1 mv findings.txt trip
@hint You can do both in one step: mv note1.txt trip/findings.txt

## Move many at once

A star stands for "anything". `*.mcap` means every file whose name ends in `.mcap`. The shell replaces the star with the names before the command runs.

@do Move all recordings, the files that end in .mcap, into the folder bags.
@key 1 mv *.mcap bags
@hint Try the pattern first with ls: ls *.mcap
@deep
`?` stands for exactly one character, and `[0-9]` for one digit. `{a,b}` is something else: it writes out both versions, even if no such file exists. `cp nav2.yaml{,.bak}` is a short way to make a safety copy.
@end

## Delete, with care

`rm` deletes. There is **no bin** to take things back from. Folders need `-r`.

A star after `rm` deletes everything it matches, so look first: run the pattern with `ls`, then with `rm`.

@do Delete the two files that begin with junk, and the folder old with everything in it.
@key 1 rm junk*
@key 1 rm -r old
@hint ls junk* shows what the pattern matches. A folder needs rm -r
@deep
`rm -rf` neither asks nor complains. In a ROS workspace you will often see `rm -rf build install log`, which is safe there, because colcon makes those folders again. Never put a `/` or a `~` with a space after `rm -rf`: `rm -rf ~ /bags` deletes your whole home, because of one space.
@end

@recap
- `mkdir -p` makes folders, `cp` copies, `mv` moves and renames
- `>` replaces a file, `>>` adds to it
- `*` matches any text in names. Test the pattern with `ls` first
- `rm` is final. Folders need `-r`
@end

# l3

The robot stopped at night. Its log has 1200 lines, and one of them tells you why. Reading all of it would take an hour. You will need a minute.

## Do not print it all

`cat robot.log` would send 1200 lines past you. `less` shows one page at a time:

- **Space** goes on, **b** goes back
- **/** and a word searches, **n** goes to the next hit
- **q** leaves

@do Open robot.log with less, look at a page or two, and leave with q.
@run 1 less robot.log
@solve wait 400
@solve keys 1 q
@hint If the terminal seems stuck, you are still in less. Press q.

## Look at the end

The interesting part of a log is usually at the end. `tail` prints the last lines, and `head` the first ones.

@do Show the last 5 lines of robot.log.
@run 1 tail -n 5 robot.log
@deep
`tail -f robot.log` stays open and prints new lines as they arrive. That is how you watch a robot's log while it runs. Leave it with Ctrl+C.
@end

## Search

`grep` prints the lines that contain a word. `-n` adds their line numbers.

```sh
grep -n WARN robot.log
```

@do Find the lines with the word ERROR, with their line numbers.
@key 1 grep -n ERROR robot.log
@hint It is the example above with another word. Capital letters matter. With -i they do not.

## What happened?

@ask Read the lines that grep found. What stopped the robot?
- The battery was empty
+ The lidar was not there any more
- The disk was full
- The wheels were blocked
@why "lost /dev/ttyUSB0" means that the cable or the lidar itself went away. The errors after it are only consequences: without a lidar the obstacle check gives up, and the drive stops. In a log, the **first** error usually matters most.

## See what came before

The lines just before an error often show the cause. `-B 3` prints three lines **before** each hit, `-A 3` three lines after it.

@do Show the line that contains "lost", together with the 3 lines before it.
@key 1 grep -B 3 lost robot.log

## Connect commands

A vertical bar, the **pipe**, hands the output of one command to the next one. `wc -l` counts lines. Together they count warnings:

```sh
grep WARN robot.log | wc -l
```

@do Count the lines with WARN.
@run 1 grep WARN robot.log | wc -l
@deep
Every command does one small thing, and pipes join them. The commands run at the same time, and each works on what the one before it has already printed. ROS 2 uses the same idea: small programs, connected by streams of messages.
@end

## Which program complains most?

In this log the name of the program is the third word of a line. Read this from left to right:

```sh
grep WARN robot.log | cut -d ' ' -f 3 | sort | uniq -c | sort -n
```

Take the warnings, cut out the third word, sort the names, join equal ones and count them, sort by the count. The last line is the winner.

@do Find out which program warns most often.
@run 1 grep WARN robot.log | cut -d ' ' -f 3 | sort | uniq -c | sort -n
@hint uniq only joins equal lines that follow each other. That is why there is a sort in front of it.

## Find a file by its name

You know there is a robot model on this computer, and that such files end in `.urdf`. `find` searches a folder and everything below it.

@do Find every file below your home folder that ends in .urdf
@run 1 find ~ -name "*.urdf"
@hint Keep the quotes. They stop the shell from replacing the star itself.

## Find a file by what it says

Somewhere in the folder `config` a file sets `max_speed`. `grep -r` searches **all files** in a folder.

@do Find out which file in config contains max_speed.
@key 1 grep -r max_speed config
@hint grep -r WORD FOLDER

@recap
- `less` to read, `tail` and `head` for the end and the start
- `grep` finds lines, `grep -r` finds files, `find` finds names
- `|` hands the output of one command to the next
- `sort | uniq -c | sort -n` answers "what is most frequent?"
@end

# l4

You want to change a robot's top speed, run its start script and install a small tool. Each of the three will be refused at first. That is not a fault. It is how Linux protects the computer, and you have the keys.

## Change a file

`nano` is a simple editor for the terminal. In this lab it opens the editor above the terminals, which saves by itself.

@do Open config.yaml with nano and set max_speed to 0.8
@run 1 nano config.yaml
@solve sub ~/config.yaml max_speed: 0.5 => max_speed: 0.8
@hint Click into the editor, change 0.5 to 0.8, then wait until it says Saved.
@deep
On a real robot there is only the terminal. In the real nano, **Ctrl+O** and Enter save, **Ctrl+X** leaves. If you ever land in an editor called Vim and cannot get out: press Esc, type `:q!` and Enter.
@end

## Run a script

A **script** is a file full of commands. To run a program that is in this folder, put `./` in front of its name. That means "the one right here".

@do Try to run start.sh
@run 1 ./start.sh

## Find out why

"Permission denied." Look at the file's permissions:

```sh
ls -l start.sh
```

```
-rw-r--r-- 1 kit kit 59 Dec 24 10:11 start.sh
```

After the first dash there are three groups of three letters. The first group is for the owner, the second for the owner's group, the third for everybody else. `r` is read, `w` is write, `x` is execute, which means run.

@ask Why can you not run start.sh?
- You are not its owner
- The file is empty
+ Nobody has an x, not even the owner
- It has to end in .py
@why The owner has `rw-`: read and write, but no `x`. New files never get an `x` by themselves. The computer waits until you say that this file is a program.

## Allow it

`chmod` changes permissions. `+x` adds the right to run.

@do Make start.sh executable and run it.
@run 1 chmod +x start.sh
@run 1 ./start.sh
@deep
You will also meet numbers. Each group is one digit: read counts 4, write 2, execute 1. So `chmod 755 start.sh` gives the owner 7 (all) and the others 5 (read and run). `644` is the usual value for a plain file.
@end

## Look at a protected file

Some files belong to `root`, the administrator. Try to read one:

```sh
cat /etc/robot/wifi.conf
```

`sudo` runs **one** command as root. You are allowed to use it on this computer.

@do Read /etc/robot/wifi.conf with the help of sudo.
@run 1 cat /etc/robot/wifi.conf
@run 1 sudo cat /etc/robot/wifi.conf
@deep
On your own computer, `sudo` asks for your password first. While you type it, **nothing appears**, not even stars. Many people think their keyboard is broken. Type it anyway and press Enter.
@end

## Install a program

Ubuntu gets its programs from a large, trusted collection. `apt` installs them, and because that changes the whole computer, it needs `sudo`.

`tree` shows folders as a tree. Try it, read the answer, and do what it says. When apt asks, press Enter.

@do Install tree and use it on your home folder.
@run 1 tree
@run 1 sudo apt install tree
@solve wait 900
@solve keys 1 ENTER
@key 1 tree
@hint apt asks "Continue? [Y/n]". The capital letter is the default, so Enter means yes.
@deep
ROS 2 itself is installed this way: `sudo apt install ros-lyrical-desktop`. Every ROS package has a name of the form `ros-lyrical-...`, with dashes instead of underscores. Run `sudo apt update` now and then, so that apt knows about new versions.
@end

## Do not use sudo for everything

Yesterday somebody got an error while building and wrote `sudo` in front, to be safe. Now the folder `ws` belongs to root, and nothing works without sudo any more.

```sh
ls -ld ws
```

`chown` changes the owner. `-R` includes everything inside.

@do Give the folder ws, with everything in it, back to the user kit.
@key 1 sudo chown -R kit:kit ws
@hint sudo chown -R USER:GROUP FOLDER. The user and the group are both called kit.

## Remember the rule

@ask A command fails with "Permission denied". What do you do first?
- Write sudo in front of it
- chmod 777 on everything
+ Look at who owns the file and what the command wants to do with it
- Restart the computer
@why `sudo` is right for things that belong to the whole computer, such as `apt`. For your own files it only moves the problem: the next file belongs to root as well. And `chmod 777` lets every program change that file. `ls -l` tells you what is really missing.

@recap
- `ls -l` shows who may read (r), write (w) and run (x) a file
- `chmod +x` turns a script into a program, `./name` runs it
- `sudo` is for one command that changes the whole computer
- `sudo apt install NAME` installs programs
@end

# l5

A robot runs twenty programs at the same time. Today its battery is empty after an hour instead of four. One of them is using all the power. Find it.

## Start and stop

A program keeps its terminal until it is done. `blink.sh` never is: it switches a lamp on and off forever. **Ctrl+C** asks the program in front to stop.

@do Start blink.sh, watch it for a moment, then stop it with Ctrl+C.
@run 1 ./blink.sh
@solve wait 2500
@solve stop 1

## Run it in the background

With `&` at the end, a program runs in the **background**, and you get the prompt back at once. Send its output to a file, or it will write into your typing.

@do Start blink.sh in the background, with its output in blink.log
@run 1 ./blink.sh > blink.log &
@hint Copy the whole line, with the & at the end.

## Pause and go on

You forgot the `&`? No need to stop the program:

- **Ctrl+Z** pauses it and gives you the prompt
- `bg` lets it go on in the background
- `fg` brings it back to the front
- `jobs` lists what this terminal has started

@do Start patrol.sh normally, pause it with Ctrl+Z, and let it go on in the background.
@run 1 ./patrol.sh > patrol.log
@solve wait 1200
@solve keys 1 CTRLZ
@solve wait 300
@key 1 bg
@hint Start it, press Ctrl+Z, then type bg. Check with jobs: it must say Running.

## Find the one that is busy

`top` lists all programs, the busiest first, and renews itself every second. **%CPU** is the share of one processor core that a program uses. The **Programs** view shows the same. Leave top with `q`.

@do Open top and find the program that uses most of the processor. Leave with q.
@run 1 top
@solve wait 1500
@solve keys 1 q

## Read it

@ask Which program empties the battery?
- blink.sh
- patrol.sh
+ indexer.sh
- top
@why `indexer.sh` uses nearly 100 percent of a processor core and never rests. The other two spend their time waiting. A program that waits costs almost nothing, even if it runs all day.

## End it by its number

Every program has a number, the **PID**. `pgrep` finds the PID by name, and `kill` sends the program a signal. Without an option, that is a polite "please finish".

```sh
pgrep indexer
kill 4213
```

@do End indexer.sh with kill and its own PID.
@key 1 pgrep indexer
@solve do killindexer
@hint pgrep indexer prints the number. Put it after kill. You also see it in top and in the Programs view.
@deep
`pkill indexer` does both in one step. Ctrl+C sends the signal INT, `kill` sends TERM. Both let a program tidy up first: close files, stop motors. ROS 2 nodes use that moment to say goodbye to the others.
@end

## The one that does not listen

`stuck.sh` has a fault and ignores the polite signal. `kill -9` does not ask the program. Linux simply takes it away.

@do Try to end stuck.sh politely, see that it is still there, then end it with -9.
@key 1 pkill stuck
@key 1 pgrep stuck
@key 1 pkill -9 stuck
@hint First pkill stuck. If pgrep stuck still prints a number: pkill -9 stuck

## Why not always -9?

@ask A driver switches the motors off when it ends. You end it with `kill -9`. What can happen?
- Nothing, the result is the same
- The computer restarts
+ The motors keep running, because the driver never got the chance to stop them
- The driver starts again
@why With `-9` the program gets no chance to do anything, not even one last command to its hardware. So: Ctrl+C or `kill` first, wait a few seconds, and `-9` only if nothing else helps. A good motor board also stops by itself when it hears nothing for a while.

@recap
- **Ctrl+C** stops, **Ctrl+Z** pauses, `bg` and `fg` move programs
- `command &` starts in the background
- `top` shows who is busy, `pgrep` finds the number
- `kill` asks, `kill -9` forces
@end

# l6

You typed the same five commands every morning this week. A computer is good at exactly that. Put them into a script.

## Give a value a name

A **variable** is a name for a value. No spaces around the `=`. To read it, put a `$` in front.

@do Set the variable robot to Kit, then print the sentence "Hello Kit" with it.
@run 1 robot=Kit
@run 1 echo "Hello $robot"
@deep
Double quotes keep words together and still replace `$robot`. Single quotes take everything literally: `echo 'Hello $robot'` prints the dollar sign. When a ROS message contains both quotes and variables, this is what decides whether it works.
@end

## Hand it to other programs

Your variable is known only to this shell. `export` also gives it to every program you start from here. ROS 2 reads many of its settings this way.

`printenv` shows a variable the way other programs see it.

@do Export the variable ROS_DOMAIN_ID with the value 7, and check it with printenv.
@run 1 export ROS_DOMAIN_ID=7
@run 1 printenv ROS_DOMAIN_ID

## Where commands come from

When you type `ls`, the shell looks through a list of folders until it finds a program with that name. The list is in the variable `PATH`.

@do Print the variable PATH.
@key 1 echo $PATH
@hint echo $NAME prints a variable.

## Understand PATH

@ask `ros2` answers "command not found" in a new terminal, but it worked yesterday. What is the usual reason?
- ROS 2 was deleted
+ The folder with ros2 is not in PATH, because nothing sourced ROS 2 in this terminal
- The network is down
- ros2 must be started with ./
@why `source /opt/ros/lyrical/setup.bash` adds the ROS folders to `PATH` and sets a few more variables, but only in the terminal where you run it. You meet this again in {{c1}}.

## Make it stay

Variables are gone when the terminal closes. The file `~/.bashrc` runs in **every new terminal**, so that is the place for settings you always want.

@do Add the line export ROBOT_NAME=kit to the end of ~/.bashrc, then open a second terminal with the + button and print the variable there.
@key 1 echo 'export ROBOT_NAME=kit' >> ~/.bashrc
@solve open 2
@key 2 echo $ROBOT_NAME
@hint Use >> and not >, or you delete everything else in .bashrc.
@hint A terminal that is already open does not notice the change. Open a new one with +.

## Write a script

Make a file `check.sh`. The first line says which program runs the script. The rest are ordinary commands:

```sh check.sh
#!/bin/bash
echo "Checking $(hostname)"
df -h /
free -h
```

`$( )` runs a command and puts its output in that place.

@do Write check.sh in your home folder, make it executable and run it.
@file ~/check.sh
```sh
#!/bin/bash
echo "Checking $(hostname)"
df -h /
free -h
```
@key 1 chmod +x check.sh
@key 1 ./check.sh
@hint nano check.sh opens the editor. Then chmod +x check.sh and ./check.sh

## Decide something

A script can ask questions. This one looks for a file and says what it found. `$1` is the first word after the script's name.

```sh
#!/bin/bash
if [ -f "$1" ]; then
  echo "$1 is there"
else
  echo "$1 is missing"
fi
```

The spaces inside `[ ]` are needed. `-f` means "is a file".

@do Write has.sh like this. Run it once with config.yaml and once with a name that does not exist.
@file ~/has.sh
```sh
#!/bin/bash
if [ -f "$1" ]; then
  echo "$1 is there"
else
  echo "$1 is missing"
fi
```
@key 1 chmod +x has.sh
@key 1 ./has.sh config.yaml
@key 1 ./has.sh nothing.yaml
@hint Run: ./has.sh config.yaml and then ./has.sh nothing.yaml

## Do it for every file

A loop repeats commands for each item of a list:

```sh
for f in *.yaml; do
  echo "found $f"
done
```

@do Write backup.sh, which copies every .yaml file in the folder to the same name with .bak at the end. Run it.
@file ~/backup.sh
```sh
#!/bin/bash
for f in *.yaml; do
  cp "$f" "$f.bak"
done
```
@key 1 chmod +x backup.sh
@key 1 ./backup.sh
@hint Inside the loop: cp "$f" "$f.bak"
@deep
Keep the quotes around `"$f"`. Without them, a name with a space falls apart into two names. Write `set -e` as the second line of a script to make it stop at the first command that fails, and run a script with `bash -x backup.sh` to see every command before it runs.
@end

@recap
- `name=value` sets a variable, `$name` reads it, `export` shares it
- `PATH` says where programs are, `~/.bashrc` runs in every new terminal
- A script is a text file with commands: `#!/bin/bash`, `chmod +x`, `./name`
- `$1` is the first argument, `if` decides, `for` repeats
@end

# l7

You change one value. The robot spins on the spot. You change it back, and it still spins. What else was different yesterday? Git remembers every version of your project, so you can always go back.

## Say who you are

Git writes a name next to every change. You tell it once for each computer. The name can be anything you like.

@do Set your name and an email address for Git.
@run 1 git config --global user.name "Kit"
@run 1 git config --global user.email "kit@example.com"

## Start a repository

The folder `patrol` holds a small project. `git init` turns it into a **repository**: a folder whose history Git keeps. `git status` is the command you will use most. It always tells you what is going on.

@do Go into the folder patrol, start a repository there, and ask for its status.
@run 1 cd ~/patrol
@run 1 git init
@run 1 git status

## Take the first picture

A **commit** is a picture of your files, with a message. You make it in two steps. `git add` chooses what goes in, `git commit` takes the picture. Watch the **History** view.

@do Add all files and commit them with the message "First version".
@run 1 git add .
@run 1 git commit -m "First version"
@hint The dot after git add means "everything in this folder".
@deep
Why two steps? You often change five files, and only three of them belong together. `git add` lets you choose those three, so every commit is about one thing. That makes it much easier to find the one that broke something.
@end

## Change something and look

`git diff` shows what is different from the last picture: lines with `-` are gone, lines with `+` are new.

@do Set speed in patrol.yaml to 0.4, look at the difference, and commit it.
@run 1 nano patrol.yaml
@solve sub ~/patrol/patrol.yaml speed: 0.2 => speed: 0.4
@key 1 git diff
@key 1 git add patrol.yaml
@key 1 git commit -m "Drive faster"
@hint After the change: git diff, then git add patrol.yaml, then git commit -m "Drive faster"

## Undo a mess

Now something bad happens. Run this, it destroys your file:

```sh
echo "oops" > patrol.yaml
```

`git restore` brings a file back as it was in the last commit.

@do Destroy the file with that command, then bring it back with git restore.
@run 1 echo "oops" > patrol.yaml
@key 1 git restore patrol.yaml
@hint git restore NAME. Check with cat patrol.yaml

## Try an idea without risk

A **branch** is a second line of history. You can try something there, and the main line stays as it is.

@do Make a branch called fast, set speed to 0.9 there and commit it. Then switch back to main.
@run 1 git switch -c fast
@solve sub ~/patrol/patrol.yaml speed: 0.4 => speed: 0.9
@key 1 git commit -am "Try 0.9"
@key 1 git switch main
@hint git switch -c fast makes the branch and goes there. Edit the file, then git commit -am "Try 0.9", then git switch main
@hint Look at patrol.yaml after you have switched back. It says 0.4 again.

## Take the idea over

The test went well. `git merge` brings the commits of another branch into the one you are on.

@do On main, merge the branch fast.
@run 1 git merge fast
@deep
If both branches changed the **same line**, Git cannot know which one is right. It stops with "CONFLICT" and writes both versions into the file, between `<<<<<<<` and `>>>>>>>`. Delete the lines you do not want, along with the marks, then `git add` the file and commit. It looks frightening the first time and is normal after the third.
@end

## Leave the rubbish out

A build makes hundreds of files that nobody needs to keep. The file `.gitignore` lists what Git should not see. In a ROS 2 workspace that is `build/`, `install/` and `log/`.

@do Write build/ into a file called .gitignore, and commit that file. The folder build must not be in the commit.
@key 1 echo "build/" > .gitignore
@key 1 git add .gitignore
@key 1 git commit -m "Ignore build files"
@hint After writing .gitignore, git status no longer mentions build.

## Send it to a server

So far, everything is on this one computer. A server such as GitHub keeps a second copy and lets others work with you. This lab has a pretend server.

`git remote add` gives its address a short name, by habit `origin`. `git push` uploads your commits.

@do Connect the repository to the server and push the branch main.
@run 1 git remote add origin https://git.example/kit/patrol.git
@run 1 git push -u origin main
@deep
The other direction is `git clone ADDRESS`, which downloads a whole repository, and `git pull`, which fetches what others have pushed since. Most ROS 2 packages live on GitHub, so `git clone` into `~/ros2_ws/src` is how you get the ones that apt does not have.
@end

@recap
- `git status` whenever you are unsure
- `git add` chooses, `git commit -m` records
- `git diff` shows changes, `git restore` throws them away
- `git switch -c` opens a branch, `git merge` brings it back
- `git push` uploads, `git pull` downloads
@end

# l8

@report
**The patrol robot in the basement has stopped.** It should drive a round every night. This morning the wheels were cold, and its log ends in the middle of the night. Nobody wants to go down there. You can reach its computer over the network: the name is `robot`.
@end

`ssh robot` opens a terminal on the other computer. From then on, everything you type runs **there**. The prompt changes to `kit@robot`. With `exit` you come back.

The robot's program is `~/patrol.sh`. It writes a line into `~/patrol.log` after each round.

## Work the evidence

Everything you need is in the levels before this one: read messages, look at files, see what is running, see what fills the disk. There is more than one thing wrong.

@goal The disk of the robot has free space again
@goal The recording ~/bags/basement_map.mcap is still there. It cannot be made again
@goal Nothing uses up the processor any more
@goal patrol.sh is running on the robot and writes its log
@goal It keeps running after you have logged out
@hint Log in and try to start it: ssh robot, then ./patrol.sh. Read the message carefully.
@hint df -h shows how full the disk is. du -sh * shows what takes up the space. Look inside bags with ls -lh.
@hint top shows what keeps the processor busy.
@hint patrol.sh also needs the right to run, and a complete patrol.conf. Its own message tells you what is missing.
@hint Start it in the background, or it ends when you leave: nohup ./patrol.sh &
@key 1 ssh robot
@key 1 du -sh bags/*
@key 1 rm bags/test_*.mcap
@key 1 pkill indexer
@key 1 chmod +x patrol.sh
@key 1 echo "SPEED=0.3" >> patrol.conf
@key 1 nohup ./patrol.sh &
@solve wait 6500
@key 1 exit

@debrief
Four things had come together, which is how robots usually fail:

1. **The disk was full.** Old test recordings filled it, so the program could not write its log and gave up. Recordings are large: always decide who deletes them.
2. **A forgotten program** kept the processor busy.
3. **patrol.sh had lost its x.** That happens when files are copied through a USB stick or a web page.
4. **A setting was missing** in `patrol.conf`.

Logging in, reading the message, and checking disk, processes and permissions in that order solves a surprising number of robot problems. In {{h3}} you will make a robot start its programs by itself.
@end
