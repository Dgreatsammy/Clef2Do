#KiroweenHackathon26

I built Clef2Do for the Kiroween Resurrection category: it turns sheet music into tonic sol-fa.

Tonic sol-fa is a notation from the 1840s, still used by choirs in many places. Printed sol-fa hymnals are hard to find, but staff scores in MusicXML are common. So Clef2Do reads a MusicXML or MXL score and shows it in compact movable-do sol-fa, one row per voice, next to optional staff notation. It plays each part, with solo, tempo and transpose, and it prints.

It runs entirely in the browser. No account, no upload, and it works offline after the first load.

It is a beta. The staff view ignores the mixer, the microphone melody recorder has only been tested with synthetic audio, and some notation (tuplets, grace notes) is not drawn yet. The README lists everything.

I built it with Kiro: steering files, specs, a numbered decision log, and agents that implemented changes through pull requests.

Try it: https://solfa-studio.oluwaseunsdr.workers.dev/
Demo video: [VIDEO URL]
Write-up: [BLOG URL]

#Kiro #Kiroween #MusicXML #SolFa
