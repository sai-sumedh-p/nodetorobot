// Short manual pages for the Linux commands of the lab. `man ls`, `ls --help`
// and the reference page all read them.
// name: [what it does, how to call it, [option, meaning]..., [[example, meaning]...]]
export const GROUPS = [
  ['Find your way', ['pwd', 'ls', 'cd', 'tree', 'file', 'stat', 'which']],
  ['Files and folders', ['mkdir', 'touch', 'cp', 'mv', 'rm', 'rmdir', 'ln', 'nano', 'tar']],
  [
    'Read and search',
    ['cat', 'less', 'head', 'tail', 'grep', 'find', 'wc', 'sort', 'uniq', 'cut', 'tr', 'sed', 'diff'],
  ],
  ['Permissions and software', ['chmod', 'chown', 'sudo', 'apt', 'usermod']],
  [
    'Programs',
    ['ps', 'top', 'kill', 'pkill', 'jobs', 'nohup', 'watch', 'timeout', 'systemctl', 'journalctl'],
  ],
  ['The shell', ['echo', 'export', 'source', 'alias', 'history', 'man', 'xargs', 'tee', 'bash']],
  [
    'Computer and network',
    ['df', 'du', 'free', 'uname', 'ip', 'ping', 'ssh', 'scp', 'rsync', 'curl', 'lsusb'],
  ],
];
export const MAN = {
  pwd: ['print the folder you are in', 'pwd', [], [['pwd', 'where am I?']]],
  ls: [
    'list the contents of a folder',
    'ls [OPTION]... [FILE]...',
    [
      ['-l', 'one per line, with permissions, owner, size and date'],
      ['-a', 'show hidden files too (their names begin with a dot)'],
      ['-h', 'with -l: sizes like 4.0K and 2.3G'],
      ['-t', 'newest first'],
      ['-S', 'largest first'],
      ['-r', 'turn the order round'],
      ['-R', 'look into all folders below'],
      ['-d', 'show the folder itself, not its contents'],
    ],
    [
      ['ls -la', 'everything here, in detail'],
      ['ls -lht ~/bags', 'recordings, newest first'],
    ],
  ],
  cd: [
    'go to another folder',
    'cd [FOLDER]',
    [
      ['cd', 'without a name: go home'],
      ['cd ..', 'one folder up'],
      ['cd -', 'back to where you were before'],
    ],
    [['cd ~/ros2_ws/src', 'go to your packages']],
  ],
  tree: [
    'show folders as a tree',
    'tree [OPTION]... [FOLDER]',
    [
      ['-L N', 'only N levels deep'],
      ['-a', 'hidden files too'],
      ['-d', 'folders only'],
      ['-I PATTERN', 'leave out names that match'],
    ],
    [['tree -L 2 ~/ros2_ws', 'the top of a workspace']],
  ],
  file: ['say what kind of file something is', 'file FILE...', [], [['file bag_0.mcap', 'what is this?']]],
  stat: [
    'show all facts about a file',
    'stat FILE...',
    [],
    [['stat start.sh', 'size, permissions and dates']],
  ],
  which: [
    'show which program a command runs',
    'which COMMAND...',
    [],
    [['which ros2', 'is ROS sourced, and from where?']],
  ],
  mkdir: [
    'make a folder',
    'mkdir [OPTION]... FOLDER...',
    [['-p', 'make the folders above it too, and do not complain if it exists']],
    [['mkdir -p ~/ros2_ws/src', 'a new workspace']],
  ],
  touch: [
    'make an empty file, or renew the date of a file',
    'touch FILE...',
    [],
    [['touch COLCON_IGNORE', 'colcon skips this folder']],
  ],
  cp: [
    'copy files and folders',
    'cp [OPTION]... SOURCE... DESTINATION',
    [
      ['-r', 'copy folders with everything in them'],
      ['-n', 'never overwrite'],
      ['-v', 'say what is copied'],
    ],
    [
      ['cp nav2.yaml nav2.yaml.bak', 'a safety copy before you edit'],
      ['cp -r bags /media/usb', 'copy a whole folder'],
    ],
  ],
  mv: [
    'move or rename',
    'mv [OPTION]... SOURCE... DESTINATION',
    [
      ['-n', 'never overwrite'],
      ['-v', 'say what is moved'],
    ],
    [
      ['mv old.yaml new.yaml', 'rename'],
      ['mv *.mcap ~/bags', 'move all recordings'],
    ],
  ],
  rm: [
    'delete files for good; there is no bin',
    'rm [OPTION]... FILE...',
    [
      ['-r', 'delete folders with everything in them'],
      ['-i', 'ask before each file'],
      ['-f', 'do not ask and do not complain'],
      ['-v', 'say what is deleted'],
    ],
    [['rm -r build install log', 'clean a workspace, then build again']],
  ],
  rmdir: [
    'delete an empty folder',
    'rmdir FOLDER...',
    [],
    [['rmdir old', 'fails if something is still in it']],
  ],
  ln: [
    'make a link: a second name for a file',
    'ln -s TARGET NAME',
    [
      ['-s', 'a symbolic link, the usual kind'],
      ['-f', 'replace an existing link'],
    ],
    [['ln -s ~/ros2_ws/src/kit_py ~/kit', 'a short cut to a package']],
  ],
  nano: [
    'edit a text file',
    'nano FILE',
    [
      ['Ctrl+O', 'save (in this lab the editor saves by itself)'],
      ['Ctrl+X', 'leave'],
      ['Ctrl+W', 'search'],
    ],
    [['nano ~/.bashrc', 'change what new terminals do']],
  ],
  tar: [
    'pack files into one archive, or unpack it',
    'tar OPTIONS ARCHIVE [FILE]...',
    [
      ['-c', 'create an archive'],
      ['-x', 'extract'],
      ['-t', 'list what is inside'],
      ['-z', 'compress with gzip'],
      ['-f FILE', 'the archive'],
      ['-v', 'name every file'],
      ['-C FOLDER', 'work in that folder'],
    ],
    [
      ['tar -czf bags.tar.gz bags', 'pack'],
      ['tar -xzf bags.tar.gz', 'unpack'],
    ],
  ],
  cat: [
    'print files',
    'cat [OPTION]... [FILE]...',
    [['-n', 'number the lines']],
    [['cat package.xml', 'show a short file']],
  ],
  less: [
    'read a long text page by page',
    'less [FILE]',
    [
      ['Space', 'next page'],
      ['b', 'previous page'],
      ['/word', 'search; n goes to the next hit'],
      ['G', 'to the end; g to the start'],
      ['q', 'leave'],
    ],
    [
      ['less robot.log', 'read a log'],
      ['ros2 topic list | less', 'read long output'],
    ],
  ],
  head: [
    'print the first lines',
    'head [-n N] [FILE]...',
    [['-n N', 'how many lines; 10 if you do not say']],
    [['head -n 3 poses.csv', 'the first three lines']],
  ],
  tail: [
    'print the last lines',
    'tail [-n N] [-f] [FILE]...',
    [
      ['-n N', 'how many lines; 10 if you do not say'],
      ['-n +N', 'from line N to the end'],
      ['-f', 'stay and print new lines as they come'],
    ],
    [['tail -f robot.log', 'watch a log while the robot runs']],
  ],
  grep: [
    'print the lines that contain a pattern',
    'grep [OPTION]... PATTERN [FILE]...',
    [
      ['-i', 'ignore upper and lower case'],
      ['-n', 'show line numbers'],
      ['-r', 'search all files in a folder'],
      ['-v', 'lines that do not match'],
      ['-c', 'only count'],
      ['-l', 'only the names of the files'],
      ['-A N, -B N, -C N', 'also N lines after, before, around'],
      ['-E', 'extended patterns such as a|b'],
      ['-w', 'whole words only'],
    ],
    [
      ['grep -n ERROR robot.log', 'where are the errors?'],
      ['grep -rn cmd_vel ~/ros2_ws/src', 'which files mention a topic?'],
    ],
  ],
  find: [
    'look for files by name, size or age',
    'find [FOLDER]... [TEST]...',
    [
      ['-name "PATTERN"', 'by name; put quotes round it'],
      ['-iname "PATTERN"', 'the same, ignoring case'],
      ['-type f, -type d', 'files only, folders only'],
      ['-size +100M', 'larger than 100 MB'],
      ['-maxdepth N', 'at most N folders deep'],
      ['-exec CMD {} \\;', 'run a command on each hit'],
      ['-delete', 'delete each hit'],
    ],
    [
      ['find ~ -name "*.urdf"', 'all robot models'],
      ['find ~ -size +1G', 'what fills the disk?'],
    ],
  ],
  wc: [
    'count lines, words and characters',
    'wc [OPTION]... [FILE]...',
    [
      ['-l', 'lines only'],
      ['-w', 'words only'],
      ['-c', 'characters only'],
    ],
    [['ros2 node list | wc -l', 'how many nodes?']],
  ],
  sort: [
    'sort lines',
    'sort [OPTION]... [FILE]...',
    [
      ['-n', 'as numbers'],
      ['-h', 'as sizes such as 2K and 1G'],
      ['-r', 'largest first'],
      ['-u', 'each line once'],
      ['-k N', 'by column N'],
      ['-t C', 'columns are separated by C'],
    ],
    [['du -sh * | sort -h', 'the largest at the end']],
  ],
  uniq: [
    'join equal lines that follow each other',
    'uniq [OPTION]... [FILE]',
    [
      ['-c', 'put the count in front'],
      ['-d', 'only lines that appear more than once'],
    ],
    [['sort names.txt | uniq -c', 'how often does each name appear?']],
  ],
  cut: [
    'print columns of a text',
    'cut -d C -f LIST [FILE]...',
    [
      ['-d C', 'columns are separated by C'],
      ['-f LIST', 'which columns: 1 or 1,3 or 2-4'],
      ['-c LIST', 'which characters'],
    ],
    [['cut -d, -f2 poses.csv', 'the second column of a table']],
  ],
  tr: [
    'replace or delete characters',
    'tr [OPTION]... SET1 [SET2]',
    [
      ['-d', 'delete the characters'],
      ['-s', 'squeeze repeats into one'],
    ],
    [['tr a-z A-Z < name.txt', 'to upper case']],
  ],
  sed: [
    'change text by rules',
    "sed [OPTION]... 'RULE' [FILE]...",
    [
      ['s/old/new/', 'replace the first hit in each line'],
      ['s/old/new/g', 'replace every hit'],
      ['/text/d', 'delete lines with text'],
      ["-n '5,10p'", 'print only lines 5 to 10'],
      ['-i', 'change the file itself'],
    ],
    [["sed -i 's/0.5/0.8/' limits.yaml", 'change a value in a file']],
  ],
  diff: [
    'show how two files differ',
    'diff [OPTION]... FILE1 FILE2',
    [['-u', 'with some lines around each change, as Git shows it']],
    [['diff -u nav2.yaml.bak nav2.yaml', 'what did I change?']],
  ],
  chmod: [
    'change who may read, write and run a file',
    'chmod MODE FILE...',
    [
      ['+x', 'allow running it'],
      ['u+w', 'the owner (u) may write; g is the group, o the others'],
      ['go-rwx', 'nobody else may do anything'],
      ['755', 'owner rwx, others r-x: usual for programs'],
      ['644', 'owner rw-, others r--: usual for files'],
      ['-R', 'the whole folder'],
    ],
    [['chmod +x start.sh', 'make a script runnable']],
  ],
  chown: [
    'change the owner of a file',
    'sudo chown USER[:GROUP] FILE...',
    [['-R', 'the whole folder']],
    [['sudo chown -R kit:kit ~/ros2_ws', 'after building with sudo by mistake']],
  ],
  sudo: [
    'run one command as the administrator, root',
    'sudo COMMAND [ARGUMENT]...',
    [
      ['-i', 'open a root shell; leave it with exit'],
      ['-E', 'keep your environment variables'],
    ],
    [
      ['sudo apt install tree', 'install a program'],
      ['sudo reboot', 'restart the computer'],
    ],
  ],
  apt: [
    'install and remove programs',
    'apt COMMAND [PACKAGE]...',
    [
      ['update', 'fetch the list of available packages'],
      ['install NAME', 'install'],
      ['remove NAME', 'remove'],
      ['search WORD', 'look for a package'],
      ['upgrade', 'renew everything that is installed'],
      ['-y', 'answer yes to all questions'],
    ],
    [['sudo apt update && sudo apt install ros-lyrical-nav2-bringup', 'install a ROS package']],
  ],
  usermod: [
    'change a user, for example the groups',
    'sudo usermod -aG GROUP USER',
    [['-aG GROUP', 'add the user to a group and keep the others']],
    [['sudo usermod -aG dialout $USER', 'may use USB serial ports, after logging in again']],
  ],
  ps: [
    'list running programs',
    'ps [aux]',
    [
      ['(nothing)', 'only those of this terminal'],
      ['aux', 'all, with owner and load'],
    ],
    [['ps aux | grep python', 'which Python programs run?']],
  ],
  top: [
    'watch running programs, busiest first',
    'top',
    [
      ['q', 'leave'],
      ['-b -n 1', 'print once and stop'],
    ],
    [['top', 'what uses the processor?']],
  ],
  kill: [
    'send a signal to a program, usually to end it',
    'kill [-SIGNAL] PID...',
    [
      ['(nothing)', 'TERM: please finish'],
      ['-INT', 'the same as Ctrl+C'],
      ['-KILL or -9', 'stop at once; the program cannot tidy up'],
    ],
    [['kill 4213', 'end a program by its number']],
  ],
  pkill: [
    'end programs by name',
    'pkill [OPTION]... PATTERN',
    [
      ['-f', 'search the whole command line'],
      ['-INT', 'the same as Ctrl+C'],
      ['-9', 'stop at once'],
    ],
    [['pkill -f turtlesim', 'end every turtlesim']],
  ],
  jobs: [
    'list what this terminal runs in the background',
    'jobs',
    [
      ['fg %1', 'bring job 1 to the front'],
      ['bg %1', 'let a stopped job go on in the background'],
      ['Ctrl+Z', 'stop the program in front for now'],
    ],
    [['jobs', 'what did I start with &?']],
  ],
  nohup: [
    'keep a program running after you log out',
    'nohup COMMAND &',
    [],
    [['nohup ./record.sh &', 'record while you close the laptop']],
  ],
  watch: [
    'run a command again and again',
    'watch [-n SECONDS] COMMAND',
    [
      ['-n S', 'every S seconds; 2 if you do not say'],
      ['Ctrl+C', 'leave'],
    ],
    [['watch -n 1 ros2 node list', 'see nodes appear']],
  ],
  timeout: [
    'stop a command after a while',
    'timeout SECONDS COMMAND',
    [],
    [['timeout 5 ros2 topic echo /odom', 'listen for five seconds']],
  ],
  systemctl: [
    'start, stop and check services',
    'systemctl COMMAND [SERVICE]',
    [
      ['status NAME', 'is it running? shows the last messages'],
      ['start, stop, restart', 'now; needs sudo'],
      ['enable, disable', 'at every start of the computer; needs sudo'],
      ['daemon-reload', 'read changed service files again; needs sudo'],
    ],
    [['sudo systemctl enable --now kit', 'start now and at every boot']],
  ],
  journalctl: [
    'read the messages of services',
    'journalctl [OPTION]...',
    [
      ['-u NAME', 'only this service'],
      ['-n N', 'the last N lines'],
      ['-f', 'stay and print new lines'],
    ],
    [['journalctl -u kit -f', 'watch a service']],
  ],
  echo: [
    'print words',
    'echo [OPTION]... [WORD]...',
    [
      ['-n', 'no new line at the end'],
      ['-e', 'understand \\n and \\t'],
    ],
    [
      ['echo $ROS_DISTRO', 'which ROS is sourced?'],
      ['echo "text" >> notes.txt', 'add a line to a file'],
    ],
  ],
  export: [
    'set a variable for the programs you start',
    'export NAME=VALUE',
    [],
    [
      ['export ROS_DOMAIN_ID=7', 'for this terminal'],
      ['export PATH="$HOME/bin:$PATH"', 'look for programs in ~/bin too'],
    ],
  ],
  source: [
    'run a file inside this shell, so that its settings stay',
    'source FILE',
    [['. FILE', 'the same, shorter']],
    [['source install/setup.bash', 'make your workspace known']],
  ],
  alias: [
    'give a command a short name',
    "alias NAME='COMMAND'",
    [],
    [["alias cb='colcon build --symlink-install'", 'less typing']],
  ],
  history: [
    'list the commands you typed',
    'history [N]',
    [
      ['!!', 'the last command again'],
      ['!12', 'command number 12 again'],
      ['Ctrl+R', 'search while you type'],
    ],
    [['history | grep launch', 'how did I start it yesterday?']],
  ],
  man: [
    'show the manual page of a command',
    'man COMMAND',
    [
      ['q', 'leave'],
      ['/word', 'search'],
    ],
    [
      ['man grep', 'how does grep work?'],
      ['ls --help', 'a shorter help, for most commands'],
    ],
  ],
  xargs: [
    'turn lines into arguments of a command',
    'xargs [OPTION]... COMMAND',
    [
      ['-n N', 'N at a time'],
      ['-I {}', 'put each line where {} stands'],
    ],
    [['ros2 topic list | xargs -n 1 ros2 topic type', 'the type of every topic']],
  ],
  tee: [
    'write to a file and to the screen',
    'tee [-a] FILE...',
    [['-a', 'add to the file']],
    [
      ['colcon build | tee build.txt', 'see it and keep it'],
      ['echo text | sudo tee /etc/file', 'write to a file that belongs to root'],
    ],
  ],
  bash: [
    'the shell itself; also runs scripts',
    'bash [OPTION]... [FILE [ARGUMENT]...]',
    [
      ['-x', 'print every command before it runs'],
      ["-c 'COMMANDS'", 'run a text as commands'],
    ],
    [['bash -x start.sh', 'find out where a script goes wrong']],
  ],
  df: [
    'show how full the disks are',
    'df [-h]',
    [['-h', 'sizes that are easy to read']],
    [['df -h', 'is there room for a recording?']],
  ],
  du: [
    'show how much room folders take',
    'du [OPTION]... [FILE]...',
    [
      ['-s', 'only the sum'],
      ['-h', 'sizes that are easy to read'],
      ['-d N', 'N levels deep'],
    ],
    [['du -sh ~/bags', 'how big are my recordings?']],
  ],
  free: [
    'show how much memory is used',
    'free [-h]',
    [['-h', 'sizes that are easy to read']],
    [['free -h', 'is the memory full?']],
  ],
  uname: [
    'show the system',
    'uname [-a]',
    [
      ['-m', 'the processor: x86_64 or aarch64'],
      ['-r', 'the version of the kernel'],
    ],
    [['uname -m', 'which download do I need?']],
  ],
  ip: [
    'show network addresses',
    'ip a',
    [
      ['a', 'addresses'],
      ['r', 'routes'],
    ],
    [['ip a', 'what is my address?']],
  ],
  ping: [
    'check whether another computer answers',
    'ping [-c N] HOST',
    [['-c N', 'only N times']],
    [['ping -c 3 robot', 'is the robot there?']],
  ],
  ssh: [
    'work on another computer',
    'ssh [USER@]HOST [COMMAND]',
    [['exit', 'come back']],
    [
      ['ssh kit@192.168.1.42', 'log in to the robot'],
      ["ssh robot 'df -h'", 'run one command there'],
    ],
  ],
  scp: [
    'copy files between computers',
    'scp [-r] SOURCE... DESTINATION',
    [
      ['HOST:PATH', 'a file on the other computer'],
      ['-r', 'whole folders'],
    ],
    [
      ['scp robot:bags/run1.mcap .', 'fetch a recording'],
      ['scp nav2.yaml robot:config/', 'send a file'],
    ],
  ],
  rsync: [
    'copy only what has changed',
    'rsync -av SOURCE DESTINATION',
    [
      ['-a', 'whole folders, with permissions and dates'],
      ['-v', 'name the files'],
    ],
    [['rsync -av src/ robot:ros2_ws/src/', 'bring the robot up to date']],
  ],
  curl: [
    'fetch something from the web',
    'curl [OPTION]... URL',
    [
      ['-O', 'keep the name of the file'],
      ['-o NAME', 'choose a name'],
      ['-s', 'no progress bar'],
    ],
    [['curl -O https://example.com/map.yaml', 'download a file']],
  ],
  lsusb: ['list what is plugged into USB', 'lsusb', [], [['lsusb', 'does the computer see the lidar?']]],
};
const wrap = (t, w, pad) => {
  const out = [];
  let l = '';
  for (const x of t.split(' ')) {
    if (l && l.length + x.length + 1 > w - pad) {
      out.push(l);
      l = x;
    } else l = l ? `${l} ${x}` : x;
  }
  out.push(l);
  return out.map((s) => ' '.repeat(pad) + s).join('\n');
};
export function manPage(n, w = 80) {
  const [what, how, opts, ex] = MAN[n];
  const b = (s) => `\x1b[1m${s}\x1b[0m`;
  const W = Math.min(w, 86);
  const head = `${n.toUpperCase()}(1)`;
  return [
    `${head}${'Linux commands'.padStart(Math.max(16, Math.floor(W / 2) + 7 - head.length))}`,
    '',
    b('NAME'),
    `       ${n} - ${what}`,
    '',
    b('SYNOPSIS'),
    `       ${how}`,
    ...(opts.length ? ['', b('OPTIONS'), ...opts.map(([o, m]) => `       ${b(o)}\n${wrap(m, W, 14)}`)] : []),
    '',
    b('EXAMPLES'),
    ...ex.map(([c, m]) => `       ${c}\n${wrap(m, W, 14)}`),
    '',
  ].join('\n');
}
export const usage = (n) => {
  const [what, how, opts, ex] = MAN[n];
  const w = Math.max(10, ...opts.map(([o]) => o.length)) + 4;
  return `Usage: ${how}\n${what.charAt(0).toUpperCase()}${what.slice(1)}.\n\n${opts.map(([o, m]) => `  ${o.padEnd(w)}${m}`).join('\n')}${opts.length ? '\n\n' : ''}Example: ${ex[0][0]}\n`;
};
