# ============================================================
#  LESSON 1: Your first Python program
# ============================================================
#
#  Hi Niraj! Any line starting with # is a "comment".
#  Python skips it completely. Comments are notes for humans.
#
#  Python runs this file from TOP to BOTTOM, one line at a time.
#  That's the first big idea of programming: computers follow
#  instructions in order, exactly as written. No guessing.
#
#  You'll learn 4 things here:
#    1. print()     -> show something on the screen
#    2. variables   -> store information with a name
#    3. input()     -> ask the person a question
#    4. if / else   -> make decisions
# ============================================================


# ----- 1. PRINT: showing things on screen -----
# print() displays whatever is inside the brackets.
# Text must be inside quotes "like this". Text is called a "string".
print("Hello! I'm a Python program written by Niraj.")
print("Let's get to know each other.")
print()  # an empty print() just makes a blank line


# ----- 2 & 3. VARIABLES and INPUT -----
# input() shows a question, waits for the person to type, then gives back
# whatever they typed. The "=" sign means "store the thing on the right
# in the name on the left". It does NOT mean "equals" like in math.
name = input("What's your name? ")

# Now "name" holds what they typed. Combine strings with + to build a sentence.
print("Nice to meet you, " + name + "!")
print()


# ----- NUMBERS -----
# input() ALWAYS gives back text, even if you type 25.
# int() converts text into a whole number ("integer") so we can do math.
age = int(input("How old are you? "))

# Python does math with + - * (times) and / (divide).
days_alive = age * 365
print("You've been alive for about", days_alive, "days.")
# Tip: separating things with commas in print() adds spaces automatically,
# and it works with numbers too. No need to convert them.

# A tiny peek at how computers think: everything is stored as 1s and 0s.
# bin() shows a number in binary (the computer's own language).
print("Your age in binary (how the computer stores it) is:", bin(age)[2:])
print()


# ----- 4. IF / ELSE: making decisions -----
# The computer checks a condition. If it's True, it runs the indented lines
# under "if". Otherwise it runs the lines under "else".
# Indentation (the 4 spaces) MATTERS in Python. It shows what belongs where.
answer = input("Do you like tech? (yes/no) ")

if answer.lower() == "yes":         # .lower() turns "YES" or "Yes" into "yes"
    print("Same here! You're in the right place.")   # "==" means "is it equal to?"
else:
    print("No worries. Maybe Python will change your mind!")

print()
print("Program finished. You just ran", name + "'s", "first lesson!")


# ============================================================
#  YOUR TURN (homework). Change the code, run it again, see what happens:
#
#   1. Add a question asking for their favourite colour, and print it back.
#   2. Calculate how many HOURS they've been alive (hint: days * 24).
#   3. Add an "elif" (else-if) so that typing "maybe" gets its own reply:
#
#          if ...:
#              ...
#          elif answer.lower() == "maybe":
#              print("...")
#          else:
#              ...
#
#   4. Break something on purpose: delete a quote mark or a bracket and
#      run it. Read the error message. Errors are clues, not failures!
# ============================================================
