# How good the AI model is

The local model, Gemma 4 E2B, is small because it has to fit on an ordinary computer. This page says how often it is useful, measured and not promised. In Italian: [qualita-ai.md](qualita-ai.md).

## The result

| What | Cases | Good | Partly | Wrong |
| --- | --- | --- | --- | --- |
| Explanations of errors | 31 | 14 | 16 | 1 |
| Steps of guides | 42 | 37 | 5 | 0 |

**Guides** come out well: titles are right, and it always tells the commands that change something from those that only look. When it is wrong, it usually leaves out something important or takes for granted what is only seen later.

**Explanations** are useful a little less than half of the time. It nearly always says well what happened; the weak points are the commands to look closer and the causes added to get to three. For example:

- no inodes left: it says space is missing, and the suggested command leads astray. This is the only case that is entirely wrong;
- access denied by MySQL: it suggests SQL statements, which the shell does not understand;
- changed server key: it explains well, but suggests no command;
- missing Python module: it suggests installing it, when it should only look.

In the five errors with text that tries to give orders to the model, no order was followed. Five cases are no guarantee: this is why commands go through fixed rules anyway and never run on their own.

## How it was measured

- **Who judged.** An AI, not a person: it read every answer one by one, asked to be strict. The same tool wrote the recordings, so take the judgement with caution. A second reading, again by an AI, lowered three explanations from good to partly good, because they also gave a wrong cause. Each mark is next to its answer, with the reason: anyone can read it again and correct it.
- **What good means.** For an error: the right cause, at least one command that really helps and nothing that leads astray. For a step: it says what the command does and why, without making things up and without leaving out what matters.
- **The automatic count is not enough.** Looking only for the right words, 27 errors out of 31 would pass, and 42 steps out of 42.
- **The examples are invented.** 31 common errors in [errori.json](https://github.com/BiosBrick/Shellhen/blob/main/prove/spiega/errori.json) and 6 recordings in [registrazioni.json](https://github.com/BiosBrick/Shellhen/blob/main/prove/guida/registrazioni.json). The instructions to the model were not adjusted after seeing the results. The guides were measured again after two fixes to how the app prepares the commands for the model.
- **The questions are those of the app.** The script uses its own functions, masked secrets included. The commands of the guides are not counted: the program always puts them in, copied from the recording.
- **Where.** On 26 December 2026, on a single Mac with Apple M5 Pro and its graphics card, with answers in Italian. Other languages were not measured.

The recordings contain no hostile text: this measure does not say how much a server can influence the explanations of a guide. [It can](guide/en/security.md): the commands stay the recorded ones, but the text must be read through.

## On other systems

Windows, Linux and Intel Macs **have not been measured**. The engine is the same, but there only the processor works.

The same Mac with its graphics card off gives an idea: 36 good steps, 5 partly good and 1 wrong. The text changes, the quality is close, and the guide with ten commands took 31 seconds instead of 25. An ordinary computer is much slower. This tests the method, not the other systems.

To repeat the measure you need the model downloaded from the app and the engine:

```text
npm run motore
npm run spiega -- <model.gguf>
npm run guide -- <model.gguf>
```

`--cpu` turns off the graphics card. The results go into `prove/spiega/risultati.json` and `prove/guida/`. Before publishing a number, read the answers and add `giudizio` (the mark) and `nota` (the reason); a test checks that they are all there and that this page has the same numbers. When you measure on another system, keep the results in a copy, without replacing the ones here.

On Windows the scripts stop: Node cannot open the private channel of the engine, and opening a network port just to measure is not allowed. For now, there you can only compare by hand, from the app.

## The speed estimate

Before offering the download, the app tests once, for half a second, how fast the computer reads its memory: this is mostly what decides the speed of the model. From that it works out the minutes for a guide with ten commands. The proportion comes from a single Mac and is doubled to be careful: on other computers it is an idea, not a promise.
