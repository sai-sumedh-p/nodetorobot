# p1

A wheel turned 12 times. How far did the robot drive? Python answers questions like this all day long inside a robot. This is where you begin to write programs.

## Use Python as a calculator

`python3` without a file name opens a prompt with three arrows, `>>>`. Type a sum and press Enter. A star multiplies, a slash divides.

@do Start python3, type 2 * 3.14159 * 0.036 and press Enter. Leave with exit()
@run 1 python3
@solve wait 900
@solve keys 1 2 SPACE * SPACE 3 . 1 4 1 5 9 SPACE * SPACE 0 . 0 3 6 ENTER
@solve wait 500
@solve keys 1 e x i t ( ) ENTER
@hint Type only the sum, without the arrows. Python prints the arrows itself.
@deep
The number is how far a wheel with a radius of 3.6 cm rolls in one turn: 22.6 cm. Python uses a point for decimals, never a comma.
@end

## Write it in a file

What you type at the arrows is gone afterwards. A program lives in a file. Open `wheel.py` in the **Code** view. It has two **variables**, names for values:

```py
radius = 0.036
turns = 12
```

Everything after a `#` is a comment. Python skips it.

@do Below the comment, work out the distance, 2 * 3.14159 * radius * turns, call it distance, and print it. Then run the file.
@file ~/code/wheel.py
```py
radius = 0.036  # of the wheel, in metres
turns = 12      # how often it turned

# Work out how far the robot drove. Call it distance and print it.
distance = 2 * 3.14159 * radius * turns
print(distance)
```
@run 1 python3 wheel.py
@hint Two lines: distance = 2 * 3.14159 * radius * turns and then print(distance)
@hint Use the names radius and turns, not the numbers. Then the program still works when a value changes.

## Say it in a sentence

`2.7143...` is hard to read. Put an `f` in front of the quotes, and Python fills in whatever is in the braces. `:.2f` means two digits after the point:

```py
print(f'The radius is {radius:.2f} m')
```

@do Change the last line, so that the program prints: Kit drove 2.71 m
@file ~/code/wheel.py
```py
radius = 0.036  # of the wheel, in metres
turns = 12      # how often it turned

# Work out how far the robot drove. Call it distance and print it.
distance = 2 * 3.14159 * radius * turns
print(f'Kit drove {distance:.2f} m')
```
@key 1 python3 wheel.py
@hint print(f'Kit drove {distance:.2f} m')

## Text is not a number

A sensor sends its reading as text. Run `sum.py` and read the last line of the message:

```sh
python3 sum.py
```

`'41'` in quotes is text, called a **string** or `str`. `41` without quotes is a whole number, an `int`. A number with a point is a `float`. Python never mixes text and numbers by itself. `int('41')` and `float('4.5')` turn text into numbers.

@do Repair sum.py so that it prints 46.
@run 1 python3 sum.py
@solve sub ~/code/sum.py reading + limit => int(reading) + limit
@key 1 python3 sum.py
@hint Turn the text into a number where it is used: int(reading)

## What is left over?

Besides `+ - * /` there are two useful signs. `7 // 2` divides without a remainder: 3. `7 % 2` gives only the remainder: 1.

@ask A wheel encoder counts 1440 ticks in each turn, and has counted 5000. What does `5000 % 1440` tell you?
- How many full turns the wheel made
+ How many ticks the wheel has moved since the last full turn
- How far the robot drove
- The speed of the wheel
@why 1440 fits into 5000 three times, and 680 are left. So the wheel is 680 ticks past its third full turn. `5000 // 1440` would be the number of full turns.

@recap
- `python3 file.py` runs a program, `python3` alone is a calculator
- `name = value` makes a variable, `print()` shows it
- `f'... {name:.2f} ...'` puts values into text
- `str` is text, `int` a whole number, `float` has a point
@end

# p2

A program that only runs from top to bottom cannot react to anything. A robot has to decide, and it has to do things again and again.

## Decide

`if` runs the lines below it only when a condition is true. The lines that belong to it are **indented** by four spaces. `elif` is "otherwise, if", `else` is "in all other cases".

```py
if temperature > 60:
    print('too hot')
elif temperature > 45:
    print('warm')
else:
    print('fine')
```

Python goes through them from the top and takes the first one that fits.

@do Complete battery.py: print "charge now" below 20, "ok" from 50 upwards, and "soon" in between.
@file ~/code/battery.py
```py
level = 18  # percent

if level < 20:
    print('charge now')
elif level < 50:
    print('soon')
else:
    print('ok')
```
@key 1 python3 battery.py
@hint Three cases: if level < 20, elif level < 50, else. Do not forget the colons.
@hint Try other values for level: 20, 49 and 50 are the interesting ones.
@deep
To compare: `<`, `>`, `<=`, `>=`, `==` for equal and `!=` for not equal. One `=` sets a variable, two `==` compare. `and`, `or` and `not` join conditions: `if level < 20 and not charging:`.
@end

## Repeat as long as

`while` repeats its indented lines as long as the condition is true. A battery loses 7 percent every 10 minutes. How long until it is down to 20 or less?

```py
while level > 20:
    level = level - 7
```

`level = level - 7` means: take the old value, subtract 7, and use the result as the new value.

The view **Step by step** goes through your program one line at a time and shows what every variable holds. Use it whenever a loop does not do what you expect.

@do Complete drain.py so that it counts the minutes: 10 more in each round. Print the minutes at the end.
@file ~/code/drain.py
```py
level = 100
minutes = 0

while level > 20:
    level = level - 7
    minutes = minutes + 10

print(minutes)
```
@key 1 python3 drain.py
@hint Inside the loop: minutes = minutes + 10. The print is below the loop, without spaces in front.

## Repeat a number of times

`for` goes through a series, one after the other. `range(4)` is a series of four numbers.

@do Run corners.py and look at which numbers it prints.
@run 1 python3 corners.py

## Where counting begins

@ask Which numbers does `range(4)` give?
- 1, 2, 3, 4
+ 0, 1, 2, 3
- 0, 1, 2, 3, 4
- 4, 3, 2, 1
@why Python counts from 0, and the end is not included. It gives four numbers, as you asked, but the last one is 3. Nearly every programming language counts like this, and so do the entries of a laser scan.

## Go through a list

Square brackets make a **list**. A `for` loop takes one item after the other:

```py
for d in distances:
    print(d)
```

@do Complete close.py: count how many distances are smaller than 0.5, and print the number.
@file ~/code/close.py
```py
distances = [1.20, 0.48, 0.95, 0.31, 2.40, 0.44, 0.50]
count = 0

for d in distances:
    if d < 0.5:
        count = count + 1

print(count)
```
@key 1 python3 close.py
@hint An if inside the for: 4 spaces for the if, 8 spaces for the line below it.

## Spaces have a meaning

In Python the spaces at the start of a line say what belongs to what. Run `broken.py`, read the message, and repair it.

@do Repair broken.py so that it prints forward three times and then stop once.
@run 1 python3 broken.py
@solve sub ~/code/broken.py for i in range(3):\nprint('forward')\n    print('stop') => for i in range(3):\n    print('forward')\nprint('stop')
@key 1 python3 broken.py
@hint The line that is repeated needs four spaces. The line that comes after the loop needs none.

## A loop without an end

Robot programs often run until somebody stops them: `while True:`. That is not a mistake.

@do Start forever.py, watch it, and stop it with Ctrl+C.
@run 1 python3 forever.py
@solve wait 2200
@solve stop 1
@hint The message ends with KeyboardInterrupt. That is only Python's word for "you pressed Ctrl+C".

@recap
- `if`, `elif`, `else` decide. The first condition that is true wins
- `while` repeats as long as, `for ... in` goes through a series
- `range(4)` is 0, 1, 2, 3
- Four spaces show what belongs to a loop or an if
@end

# p3

You need the same three lines in five places. Then you find a mistake in them. Now you have five places to repair, and you will forget one. A **function** gives those lines a name, so that they exist only once.

## Write a function

`def` makes a function. The names in brackets are its inputs. `return` hands back the result.

```py
def double(x):
    return 2 * x


print(double(21))
```

A motor may turn too fast, so every robot has a function that keeps a value between two limits. By habit it is called `clamp`.

@do Complete clamp in tools.py: return low if value is below low, high if it is above high, and otherwise value. Then run the tests.
@file ~/code/tools.py
```py
def clamp(value, low, high):
    """Keeps value between low and high."""
    if value < low:
        return low
    if value > high:
        return high
    return value


def wheel_speeds(v, w, base=0.16):
    """Turns forward speed v and turning speed w into (left, right)."""
    # Write this one in the third step.
```
@run 1 pytest test_clamp.py
@hint return ends the function at once. So you can write: if value < low: return low
@deep
`pytest` runs small programs that check yours. Open `test_clamp.py`: each test calls `clamp` and says with `assert` what must come out. You will write your own in {{h1}}.
@end

## print is not return

@ask A function ends with `print(result)` instead of `return result`. What happens in the line `speed = clamp(2.0, 0, 0.5)`?
- speed is 0.5
- Python stops with an error
+ 0.5 appears on the screen, but speed is None
- speed is the text '0.5'
@why `print` shows something to people. `return` gives it to the program. A function without `return` hands back `None`, Python's word for "nothing", and the next calculation with it fails. This is the most common mistake with functions.

## Two results, and a value that is usually the same

A robot with two wheels turns when one wheel is faster than the other. The wheels are `base` metres apart:

- left wheel: `v - w * base / 2`
- right wheel: `v + w * base / 2`

`base=0.16` in the brackets is a **default**: whoever calls the function may leave it out. `return a, b` hands back two values.

@do Complete wheel_speeds in tools.py and run its tests.
@file ~/code/tools.py
```py
def clamp(value, low, high):
    """Keeps value between low and high."""
    if value < low:
        return low
    if value > high:
        return high
    return value


def wheel_speeds(v, w, base=0.16):
    """Turns forward speed v and turning speed w into (left, right)."""
    left = v - w * base / 2
    right = v + w * base / 2
    return left, right
```
@run 1 pytest test_wheels.py
@hint return left, right. The order matters.

## Use it

`import` makes the functions of another file available. `drive.py` uses yours, but something is wrong: it prints 0.9, and the limit is 0.4.

```sh
python3 drive.py
```

@do Repair drive.py so that it prints: driving at 0.4
@run 1 python3 drive.py
@solve sub ~/code/drive.py clamp(speed, 0.0, 0.4) => speed = clamp(speed, 0.0, 0.4)
@key 1 python3 drive.py
@hint clamp does its work, but nobody keeps what it hands back.
@hint speed = clamp(speed, 0.0, 0.4)

## What happens inside stays inside

@ask Inside a function you write `limit = 0.4`. After the call, you print `limit` outside. What do you get?
- 0.4
- 0
- None
+ An error: name 'limit' is not defined
@why Variables made inside a function exist only while it runs. That is useful: two functions can both use the name `x` without disturbing each other. What the outside needs to know, you `return`.

@recap
- `def name(inputs):` makes a function, `return` hands back the result
- `print` is for people, `return` is for the program
- `base=0.16` is a default value, `return a, b` gives two results
- `from tools import clamp` uses a function from another file
@end

# p4

A lidar measures 360 distances, one for each degree, ten times a second. In Python that is a **list** of 360 numbers. Somewhere in it is the chair you are about to hit.

## Get to know the list

`scan.py` holds one scan. Each entry has a number, its **index**, counted from 0. Entry 0 looks straight ahead, and the index grows to the left, as on every ROS robot.

```py
from scan import ranges

print(len(ranges))   # how many entries
print(ranges[0])     # straight ahead
```

@do Run look.py, which does exactly this.
@run 1 python3 look.py

## Find the left

@ask One entry for each degree, 0 is straight ahead, and the index grows to the left. Which entry looks exactly to the left?
- ranges[45]
+ ranges[90]
- ranges[180]
- ranges[270]
@why A quarter turn is 90 degrees. `ranges[180]` looks backwards and `ranges[270]` to the right. You can also count from the end: `ranges[-1]` is the last entry, one degree to the right of straight ahead.

## Find the nearest

`min(ranges)` gives the smallest value of a list, and `ranges.index(x)` tells you at which index `x` is.

Write a program that says what is nearest and where. It will give a strange answer. That is part of the lesson.

@do Complete nearest.py so that it prints the smallest distance and its index, like: 0.31 at 57
@file ~/code/nearest.py
```py
from scan import ranges

nearest = min(ranges)
print(nearest, 'at', ranges.index(nearest))
```
@key 1 python3 nearest.py
@hint nearest = min(ranges), then print(nearest, 'at', ranges.index(nearest))

## Throw away nonsense

`0.0 at 12`? Nothing is 0 metres away. A lidar reports `0.0` or `inf` when it saw nothing. Real sensors always deliver some nonsense, so you filter it out first.

This makes a new list from an old one:

```py
short = [r for r in ranges if r < 1.0]
```

Read it as: r, for each r in ranges, if r is smaller than 1.0.

@do Make a list good that holds only the values above 0.1 and below 10. Print the smallest of those, and its index in ranges.
@file ~/code/nearest.py
```py
from scan import ranges

good = [r for r in ranges if 0.1 < r < 10]
nearest = min(good)
print(nearest, 'at', ranges.index(nearest))
```
@key 1 python3 nearest.py
@hint good = [r for r in ranges if 0.1 < r < 10], and then min(good)
@hint Look the index up in ranges, not in good. In good, all numbers have moved.
@deep
`inf` is a special number, infinity: `float('inf')`. It is larger than every other number, so `r < 10` removes it. There is also `nan`, "not a number", and every comparison with it is false. That is why it is safer to write down what a good value looks like than to list the bad ones.
@end

## Look only ahead

`ranges[a:b]` cuts a piece out of a list, from index a up to, but not including, b. This is called a **slice**.

- `ranges[:21]` is the first 21 entries: 0 to 20 degrees to the left
- `ranges[-20:]` is the last 20 entries: 1 to 20 degrees to the right

A `+` joins two lists.

@do Complete front.py: print the smallest good distance within 20 degrees to either side of straight ahead.
@file ~/code/front.py
```py
from scan import ranges

front = ranges[-20:] + ranges[:21]
good = [r for r in front if 0.1 < r < 10]
print(min(good))
```
@key 1 python3 front.py
@hint front = ranges[-20:] + ranges[:21], then filter front as you did before.

## Values with names

In a **dictionary**, you find values by name instead of by number. Curly brackets make one:

```py
robot = {'name': 'Kit', 'max_speed': 0.4}
print(robot['max_speed'])
robot['wheels'] = 2
```

The settings of a ROS node look like this inside Python.

@do Complete settings.py: set max_speed to 0.3, add lidar with the value True, then print each setting on its own line as name: value
@file ~/code/settings.py
```py
settings = {'name': 'Kit', 'max_speed': 0.4, 'wheels': 2}

settings['max_speed'] = 0.3
settings['lidar'] = True

for name, value in settings.items():
    print(f'{name}: {value}')
```
@key 1 python3 settings.py
@hint for name, value in settings.items(): goes through all pairs.

## When it goes wrong

@ask A scan has 360 entries. What does `ranges[360]` give you?
- The last entry
- 0.0
+ IndexError: list index out of range
- The first entry again
@why The indexes go from 0 to 359. Asking for 360 is an error, and the program stops. On a robot this happens when the code was written for one lidar and runs with another. `len(ranges)` tells you how many there really are.

@recap
- `list[0]` is the first entry, `list[-1]` the last, `len(list)` how many
- `list[a:b]` cuts out a piece, `+` joins
- `[r for r in list if ...]` keeps what you want
- `dict['name']` finds a value by its name
@end

# p5

Every ROS 2 node in Python begins with the words `class Something(Node):`. After this level you know what each of them means, and why nodes are written that way.

## Blueprint and thing

A **class** is a blueprint. From one blueprint you build as many **objects** as you like, and each has its own values.

```py
class Lamp:
    def __init__(self, colour):
        self.colour = colour
        self.on = False

    def switch(self):
        self.on = not self.on


left = Lamp('red')
right = Lamp('green')
left.switch()
```

`__init__` runs when an object is built. `self` is the object itself, so `self.on` belongs to this one lamp.

@ask After these lines, which lamps are on?
+ Only left
- Only right
- Both
- None
@why `left.switch()` calls `switch` with `self` being the left lamp. The right lamp has its own `self.on`, and nobody touched it. Two robots from the same class keep their speeds apart in the same way.

## Write a class

A battery has a state, its charge, and things you can do with it. That belongs together in one class.

@do Complete battery.py: use(amount) takes amount off self.charge, but never below 0. percent() returns the charge in percent of the capacity. Then run the tests.
@file ~/code/battery.py
```py
class Battery:
    def __init__(self, capacity):
        self.capacity = capacity
        self.charge = capacity

    def use(self, amount):
        self.charge = max(0, self.charge - amount)

    def percent(self):
        return 100 * self.charge / self.capacity
```
@run 1 pytest test_battery.py
@hint In use: self.charge = max(0, self.charge - amount)
@hint In percent: return 100 * self.charge / self.capacity

## The missing self

Run `arm.py`. The message says that `open()` "takes 0 positional arguments but 1 was given". But nobody gave it anything!

`gripper.open()` is short for `Gripper.open(gripper)`. Python always hands over the object itself as the first input, so every method needs a name for it.

@do Repair arm.py so that it prints: open
@run 1 python3 arm.py
@solve sub ~/code/arm.py def open(): => def open(self):
@key 1 python3 arm.py
@hint The method needs self between the brackets.

## Build on another class

`class Kit(Robot):` means: a Kit is a Robot, with some additions. It has everything that a Robot has. This is called **inheritance**.

If Kit has its own `__init__`, it must first let Robot do its part. That is what `super().__init__(...)` does.

@do Complete kit.py: Kit calls Robot's __init__ with the name 'kit', gets self.arm = 'folded', and wave() sets self.arm to 'up'. Then run the tests.
@file ~/code/kit.py
```py
from robot import Robot


class Kit(Robot):
    def __init__(self):
        super().__init__('kit')
        self.arm = 'folded'

    def wave(self):
        self.arm = 'up'
```
@run 1 pytest test_kit.py
@hint The first line of __init__ is super().__init__('kit')
@deep
**What if you forget `super().__init__()` in a node?** Then the part that belongs to ROS was never built. The error comes later, at the first `create_publisher` or `get_logger`, and it mentions a name with an underscore that you have never written: `'Talker' object has no attribute '_logger'`. Now you know where to look.

**A trap with lists.** A value that you write directly under `class`, outside `__init__`, belongs to the blueprint and not to one object:

```py
class Robot:
    visited = []          # one list for ALL robots

    def __init__(self):
        self.places = []  # each robot has its own
```

If one robot appends to `visited`, all robots have been there. With numbers you do not notice it, with lists you search for hours.

**The underscore.** Names like `self._speed` mean "please do not touch from outside". Python does not forbid it, it is an agreement between people.
@end

## Now read a node

```py
class Beacon(Node):
    def __init__(self):
        super().__init__('beacon')
        self.count = 0
```

@ask What does `super().__init__('beacon')` do here?
- It creates a second node called super
- It imports the package beacon
+ It lets the class Node set itself up, with the name 'beacon'
- It starts the program
@why `Node` comes from ROS 2 and knows how to announce itself, publish and listen. Your class inherits all of that, but only after Node's own `__init__` has run. Leave the line out, and the first call to ROS fails.

@recap
- A class is a blueprint, an object is a thing built from it
- `self.name` belongs to one object, every method takes `self` first
- `class Kit(Robot)` inherits everything from Robot
- `super().__init__()` lets the other class set itself up
@end

# p6

So far your program calls functions. In ROS it is the other way round: ROS calls yours, whenever a message arrives. And messages sometimes contain nonsense. Both take a little getting used to.

## Hand over a function

`bus.py` is a tiny message system, made for practice. You give it a function, and it calls that function for every message:

```py
def on_battery(level):
    print('battery', level)


bus.subscribe('battery', on_battery)
```

A function that somebody else calls is a **callback**.

@do Complete listen.py: write a function on_pose(x) that prints the word at and the value, and subscribe it to 'pose'. Then run the file.
@file ~/code/listen.py
```py
import bus


def on_pose(x):
    print('at', x)


bus.subscribe('pose', on_pose)

bus.play()  # sends the messages of a short test drive
```
@key 1 python3 listen.py
@hint def on_pose(x): and below it, indented, print('at', x)
@hint bus.subscribe('pose', on_pose) must come before bus.play()

## Without brackets

@ask Why does it say `bus.subscribe('pose', on_pose)` and not `on_pose()`?
- The brackets are optional
+ on_pose is the function itself, on_pose() would call it now and hand over its result
- Brackets are only for numbers
- It is a mistake in the example
@why With brackets you say "do it now". Without them you say "here is what to do later". If you write `on_pose()`, Python calls it at once, without a message, and stops with an error. You will see the same in every ROS 2 node: `self.create_subscription(..., self.on_pose, 10)`.

## Remember something between calls

A callback comes and goes. What it should remember belongs to an object. That is the reason why nodes are classes.

@do Complete trip.py: on_pose adds the way since the last position to self.distance. Then run the tests.
@file ~/code/trip.py
```py
import bus


class Trip:
    def __init__(self):
        self.last = None
        self.distance = 0.0
        bus.subscribe('pose', self.on_pose)

    def on_pose(self, x):
        if self.last is not None:
            self.distance += abs(x - self.last)
        self.last = x


if __name__ == '__main__':
    trip = Trip()
    bus.play()
    print(f'{trip.distance:.2f} m')
```
@run 1 pytest test_trip.py
@hint If self.last is not None: self.distance += abs(x - self.last). Then self.last = x in every case.
@hint abs() removes a minus sign, so driving backwards counts too.

## Survive nonsense

`float('n/a')` stops the program with a **ValueError**. In the middle of a drive you do not want that. `try` runs some lines, and if an error comes, `except` takes over:

```py
try:
    value = float(text)
except ValueError:
    value = None
```

@do Complete average.py: work out the average of the readings in readings.txt, and skip the lines that are not numbers.
@file ~/code/average.py
```py
total = 0.0
count = 0

for line in open('readings.txt'):
    try:
        value = float(line)
    except ValueError:
        continue
    total += value
    count += 1

print(f'{total / count:.2f}')
```
@key 1 python3 average.py
@hint continue jumps to the next round of the loop.
@deep
Only catch the errors you expect. A bare `except:` also hides your typing mistakes, and then the robot does nothing and says nothing. That is worse than a crash.
@end

## Read a traceback

When Python stops, it prints a **traceback**. Read it from the **bottom**: the last line says what happened. The lines above say where, and the lowest place is the one where it went wrong.

@do Run crash.py and read the message.
@run 1 python3 crash.py

## Where is the mistake?

@ask What went wrong in crash.py?
- The file crash.py is missing
+ In the function speed, seconds was 0, and nothing can be divided by 0
- report() has the wrong name
- print cannot show a number
@why The last line is `ZeroDivisionError: division by zero`. The place just above it is the line `return metres / seconds` in the function `speed`. The other places only show how the program got there. Two messages that arrive with the same time stamp cause exactly this error on a robot.

## Only when it is started

Python runs a file from top to bottom even when another file only **imports** it. `use.py` only wants a function from `lamp.py`, but suddenly a test text appears.

```py
if __name__ == '__main__':
    print('this runs only when the file itself is started')
```

@do Change lamp.py so that python3 use.py prints only: lamp is on. Starting lamp.py itself must still print its test text.
@run 1 python3 use.py
@solve sub ~/code/lamp.py print('testing the lamp') => if __name__ == '__main__':\n    print('testing the lamp')
@key 1 python3 use.py
@hint Put the last line of lamp.py under if __name__ == '__main__': and indent it.

@recap
- A **callback** is a function you hand over, without brackets, for others to call
- State that must last lives in `self`
- `try` and `except ValueError` survive bad data
- Read a traceback from the bottom
@end

# p7

@report
**The distance sensor jumps.** To calm it, a colleague wrote a filter: it keeps the last few readings and returns the middle one. "It works, more or less," they said. Then they went on holiday. There are seven tests. When you run them, most fail.
@end

The filter is in `filter.py`, the tests in `test_filter.py`. The tests are right. Do not change them.

Take **one** failing test at a time. Read what it expects, read what the code does, repair one thing, run again. `pytest -x` stops at the first failure.

## Make the filter work

@goal All seven tests pass
@goal The filter also handles readings that the tests do not mention
@hint "history" belongs to the class, so all filters share one list. Where should it be made?
@hint list.sort() sorts the list itself and returns None. sorted(list) returns a new, sorted list.
@hint pop() takes the last item off a list, pop(0) the first. Which one is the oldest?
@hint In reset, "history = []" makes a new local variable. In a method, you must say whose history you mean.
@hint None > 0 is an error in Python. Check for None first. Comparisons with nan are always false.
@file ~/code/filter.py
```py
"""Calms a jumpy distance sensor: the middle one of the last few readings."""


class DistanceFilter:
    def __init__(self, size=5, max_range=10.0):
        self.size = size
        self.max_range = max_range
        self.ignored = 0
        self.history = []

    def good(self, value):
        return value is not None and 0 < value <= self.max_range

    def add(self, value):
        """Takes a new reading and returns the filtered distance."""
        if self.good(value):
            self.history.append(value)
        else:
            self.ignored += 1
        if len(self.history) > self.size:
            self.history.pop(0)
        return self.value()

    def value(self):
        """The middle of the last readings, or None if there are none."""
        if not self.history:
            return None
        return sorted(self.history)[len(self.history) // 2]

    def reset(self):
        self.history = []
```
@run 1 pytest test_filter.py

@debrief
Six different mistakes, and all of them appear in real robot code:

1. `history = []` in the class body is **shared** by all objects. It belongs in `__init__`.
2. `list.sort()` returns `None` and changes the order. `sorted()` gives a new list.
3. `pop()` removed the newest reading instead of the oldest.
4. The list was one entry too long: `>` against `>=` and `+ 1` deserve a second look.
5. `None` and an empty list were not expected.
6. `reset` set a local variable that was thrown away at once.

You now know the Python that ROS 2 needs. From here on it is about robots.
@end
