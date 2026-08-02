# Contributing

The source is here so anyone can read it and check what the extension actually
does. It is source-available rather than open source: the [license](LICENSE.md)
does not let you redistribute it, publish a fork, or build something else on top
of it.

Which has an awkward consequence I would rather say out loud than let you trip
over. The usual fork, branch, pull request routine is not something the license
grants you by default. I do want the patches. You just need to ask me first, and
it is not a hard ask.

## Reporting a bug or suggesting something

No permission needed for this part. Open an issue with what you saw, what you
expected instead, and how to get there. A plain description of broken behaviour
is useful even with no code attached, so do not sit on one because you cannot
supply a fix.

## Sending code

Open an issue first, describe the change, and say you would like to write it.
I will grant permission to fork for that purpose.

By sending code you agree that I may use your contribution in Prefire, including
in the published extension, under the same terms as the rest of this repository.

## Security issues

Do not open a public issue for those. [SECURITY.md](SECURITY.md) explains where
they should go.

## Building and testing

The Build section of [README.md](README.md) covers setup. Before you send
anything, please check that this stays quiet:

```bash
npm run lint && npm test
```
