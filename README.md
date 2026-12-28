# Kofe Script
This extension adds a bunch of random commands needed by me for random reasons. I don't really have a criteria for adding commands, I just make them whenever I need them for personal usage.

## Features

### Slash Commands

- `/getexactentryuid file= field= value=` Returns the UID of the first entry that exactly matches the value in the selected field. Returns an empty string if no match is found. *SillyTavern's `/findentry` uses fuzzy matching.*
- `/getrawentryfield file= field= uid` Returns the raw text content of the selected field (default: `content`) on the selected lorebook; no macros are replaced. Returns an empty string if no match is found.
- `/newsetfromarray list` Creates a new set from an array, removing duplicate items. Returns a new list with all duplicate items removed.
- `/natsort list` Sorts the items in an array using natural sorting. For example, `"Text 8"` is placed before `"Text 10"` instead of after it.
- `/array-some list|var-name command-closure` Runs a test over a list to determine whether at least one item passes the test.
- `/array-merge source= list` Merges two arrays into one. It does not modify the source arrays and returns the new array.
- `/delete-at index= list|dictionary|var-name` Deletes the selected index from an array or list. Both the source and index accept variable names. If a variable name is supplied for the source, the variable itself is not modified.
- `/replace-once mode= pattern= replacer= text` Replaces the first match of the pattern in the provided text.
- `/yaml-to-json mode= text|dictionary` Converts YAML text into a JSON-compatible object, or converts a JSON-compatible object into YAML text.

### Fixes for LaLib Commands

> These commands override the versions provided by LaLib. Array and object values are now parsed more reliably and are no longer incorrectly treated as plain text. Variables are updated properly with the commands that are meant to mutate them, like `shift`, `push` and `pop`.

- `/shift`
- `/pop`
- `/push`
- `/foreach`

### Macros

- `{{condition::left::rule::right}}` It will perform a boolean operation. The `rule` operations are the same as the `/if` command. The macro adds two extra rules:
  - `ovlp` Checks if two arrays overlap, sharing a value - It accepts comma separated lists.
  - `test` Checks if a regex (`left`) finds a match in text (`right`).

- `{{sorttext::text::separator::glue}}` Breaks the input text into lines, sorts them, and joins them back together. The text is sorted using a natural sorting algorithm. `separator` can be text or a regular expression (Regex).
- `{{getvarindexes::varname::index0::index1::indexN}}` Fetches a local variable value at the given index path.
- `{{getglobalvarindexes::varname::index0::index1::indexN}}` Fetches a global variable value at the given index path.
- `{{setvarindexes::varname::value::index1::indexN}}` Sets a value in a nested local variable object or array.
- `{{setglobalvarindexes::varname::index1::indexN::value}}` Sets a value in a nested global variable object or array.
- `{{arrayjoin::varname|array::glue}}` Joins all values in an array using the provided glue. The default glue is `, `.
- `{{arrayshuffle::varname|array::glue}}` Shuffles the items in an array and joins them into a string using the provided glue.

- `{{condition::left::rule::right}}` Performs a boolean operation. The available rules are:
  - `not` - Checks whether `left` evaluates to truth or not, and returns the opposite value.
  - `eq` - Checks whether the values are equal.
  - `neq` - Checks whether the values are not equal.
  - `lt` - Checks whether `left` is less than `right`.
  - `lte` - Checks whether `left` is less than or equal to `right`.
  - `gt` - Checks whether `left` is greater than `right`.
  - `gte` - Checks whether `left` is greater than or equal to `right`.
  - `ovlp` - Checks whether two arrays share at least one value. Comma-separated lists are also supported.
  - `test` - Tests whether a regular expression in `left` finds a match in `right`.
  - `in` - Checks whether `right` exists in `left`. If `right` is an array, the test is performed for each item against `left`.
  - `inand` - Checks whether `right` exists in `left`. If `right` is an array, the test is performed for each item against `left`. Returns `true` only when all tests pass.
  - `nin` - Checks whether `right` does not exist in `left`. If `right` is an array, the test is performed for each item against `left`.
  - `ninand` - Checks whether `right` does not exist in `left`. If `right` is an array, the test is performed for each item against `left`. Returns `true` only when all tests pass.
  - `and` - Returns `true` if both `left` and `right` evaluate to truth.
  - `or` - Returns `true` if either `left` or `right` evaluates to truth.
  - `nor` - Returns `true` if neither `left` nor `right` evaluates to truth.
  - `len` - Returns `true` if `left` is a string or array whose length is equal to or greater than `right`.

## Installation

Install the extension using the next link with the `Install Extension` button:

```text
https://github.com/leandrojofre/SillyTavern-Kofe-Script.git