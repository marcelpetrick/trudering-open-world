// SPDX-License-Identifier: GPL-3.0-or-later
// Every published release and what is new in it for the player (REQ-055), newest first.
// Add the entry with the release commit, in all four languages and without a time: the release build
// supplies it. After the release, write the time of the GitHub release here (docs/workflow.md,
// "Release and deploy"). This file loads with the dialogs, not at the start (dialogs.ts).
// v0.6.0, v0.7.0, v0.9.0 and v0.26.0 were never published; the next release brought what is in them.
import type { Language } from "../text/words";

export interface Release {
  readonly version: string;
  /** When GitHub published it, in UTC; only the newest entry may lack it. */
  readonly released?: string;
  /** 1 to 5 bullets of at most 90 characters on what a player can see or do. */
  readonly changes: readonly string[];
  /** REQ-084: the same bullets in the other languages; every release from v0.33.0 on has them. */
  readonly texts?: Readonly<Record<Exclude<Language, "en">, readonly string[]>>;
}

export const RELEASES: readonly Release[] = [
  {
    version: "0.43.0",
    released: "2026-12-31T14:14:46Z",
    changes: [
      "About 1,500 bicycles stand all over the town. Walk up to one, and you ride.",
      "Cars drive round wrecks and blocked roads, so jams are short and streets stay busy.",
      "New in the traffic: a tiny city car. There are fewer vans and more normal cars.",
      "Your vehicle always finds a free place nearby. Hedges and fences fall at a small bump.",
      "Race for two: a solid 3D arrow shows the way, and the arches are wider.",
    ],
    texts: {
      hr: [
        "Oko 1500 bicikala stoji po cijelom gradu. Priđi jednom i već voziš.",
        "Auti zaobilaze olupine i zatvorene ceste: gužve su kratke, a ulice pune života.",
        "Novo u prometu: sićušan gradski auto. Manje je kombija, a više običnih auta.",
        "Tvoje vozilo uvijek nađe mjesto u blizini. Živice i ograde padaju već na lagani udarac.",
        "Utrka udvoje: puna 3D strelica pokazuje put, a vrata su šira.",
      ],
      zh: [
        "全城停着约 1500 辆自行车，走到车旁就能骑上。",
        "汽车会绕开事故车和堵住的路，堵车时间短，街上总有车流。",
        "路上新增了迷你小车；面包车少了，普通轿车多了。",
        "你的车总能在附近找到空位。轻轻一碰，树篱和栅栏就会倒。",
        "双人比赛：立体箭头指路，拱门也更宽了。",
      ],
      de: [
        "Rund 1.500 Fahrräder stehen in der ganzen Stadt. Geh zu einem hin, und du fährst.",
        "Autos umfahren Wracks und gesperrte Straßen: Staus sind kurz, die Straßen belebt.",
        "Neu im Verkehr: ein winziges Stadtauto. Weniger Transporter, mehr normale Autos.",
        "Dein Fahrzeug findet immer Platz in der Nähe. Hecken und Zäune fallen beim Anstupsen.",
        "Rennen zu zweit: Ein fester 3D-Pfeil zeigt den Weg, und die Tore sind breiter.",
      ],
    },
  },
  {
    version: "0.42.0",
    released: "2026-12-30T20:32:50Z",
    changes: [
      "Race for two: the arches are chequered in black and white, and the bars have names.",
      "The garage tank fires paint in the race: red with T, blue with the comma key.",
      "The police hunt both of you, and the worse one harder. They film blue's arrest too.",
      "Each race begins by day or at night, by chance.",
      "The race asks less of your computer, which helps a slower one to keep up.",
    ],
    texts: {
      hr: [
        "Utrka udvoje: vrata su u crno-bijelim kvadratima, a trake imaju nazive.",
        "Tenk iz garaže u utrci puca bojom: crveni tipkom T, plavi tipkom za zarez.",
        "Policija lovi oboje, a goreg jače. Sada snima i uhićenje plavog vozača.",
        "Svaka utrka slučajno počinje danju ili noću.",
        "Utrka manje opterećuje računalo, što pomaže sporijim računalima.",
      ],
      zh: [
        "双人比赛：拱门改成黑白方格，速度、加速和车况都标出了名称。",
        "比赛中车库里的坦克可以发射颜料：红方按 T，蓝方按逗号键。",
        "警察会追你们两个，谁更坏就派更多警车追谁。蓝方被抓也有镜头了。",
        "每场比赛随机在白天或夜晚开始。",
        "比赛对电脑的要求更低，慢一点的电脑也更跟得上。",
      ],
      de: [
        "Rennen zu zweit: Die Tore sind schwarz-weiß kariert, und die Balken haben Namen.",
        "Der Panzer aus der Garage schießt im Rennen mit Farbe: Rot mit T, Blau mit Komma.",
        "Die Polizei jagt euch beide, den Schlimmeren stärker. Auch Blau wird jetzt gefilmt.",
        "Jedes Rennen beginnt zufällig bei Tag oder bei Nacht.",
        "Das Rennen fordert den Computer weniger. Das hilft langsameren Geräten.",
      ],
    },
  },
  {
    version: "0.41.0",
    released: "2026-12-30T08:43:38Z",
    changes: [
      "New: a race for two on one computer, with a split picture, by day and at night.",
      "Ram each other, boost, take a car, a bicycle or the tank. The police come for both.",
      "Choose your own keys in the options. Your browser keeps them.",
      "Red cars, buggies, school buses and larger vans drive in the traffic. F takes them.",
      "A garage beside Kästlenstraße has a tank in it. Press E there.",
    ],
    texts: {
      hr: [
        "Novo: utrka udvoje na jednom računalu, s podijeljenom slikom, danju i noću.",
        "Zabijajte se, uzmite auto, bicikl ili tenk. Policija dolazi po oboje.",
        "U opcijama odaberi svoje tipke. Preglednik ih pamti.",
        "U prometu voze crveni auti, buggyji, školski autobusi i veći kombiji. Uzmi ih tipkom F.",
        "U garaži pokraj ulice Kästlenstraße stoji tenk. Ondje pritisni E.",
      ],
      zh: [
        "新增：两个人在一台电脑上比赛，画面分成上下两半，白天夜晚都能玩。",
        "可以互相撞车、加速，换汽车、自行车或坦克。警察会追你们两个。",
        "在选项里可以选择自己的按键，浏览器会记住。",
        "红色小车、沙滩车、校车和大货车也在路上行驶。按 F 就能开走。",
        "Kästlenstraße 旁边的车库里有一辆坦克。在那里按 E。",
      ],
      de: [
        "Neu: ein Rennen zu zweit an einem Computer, mit geteiltem Bild, bei Tag und Nacht.",
        "Rammt euch, nehmt Autos, Fahrräder oder den Panzer. Die Polizei kommt für beide.",
        "Wähle in den Optionen eigene Tasten. Dein Browser merkt sie sich.",
        "Rote Autos, Buggys, Schulbusse und große Transporter fahren im Verkehr. Nimm sie mit F.",
        "Neben der Kästlenstraße steht ein Panzer in einer Garage. Drücke dort E.",
      ],
    },
  },
  {
    version: "0.40.0",
    released: "2026-12-29T18:54:29Z",
    changes: [
      "Every vehicle has its own engine sound: small car, sports car, van, bus and electric taxi.",
      "The driver who smokes after a crash now sounds like an old German man.",
      "Cars, people, fences and hedges cast shadows in the sun, and hit cars keep theirs.",
      'New option "Smooth picture": it gets a little softer when your computer is too slow.',
      "At the edge of the map cars turn round, and none appears on top of somebody.",
    ],
    texts: {
      hr: [
        "Svako vozilo ima svoj zvuk motora: mali auto, sportski, kombi, autobus i električni taksi.",
        "Vozač koji zapali nakon sudara sada zvuči kao stariji Nijemac.",
        "Auti, ljudi, ograde i živice bacaju sjenu na suncu, a udareni auti je zadržavaju.",
        "Nova opcija „Glatka slika”: slika je malo mekša kad je računalo presporo.",
        "Na rubu karte auti se okreću, i nijedan se ne pojavi na nekome.",
      ],
      zh: [
        "每种车都有自己的发动机声：小汽车、跑车、货车、公交车和电动出租车。",
        "撞车后抽烟的司机，现在听起来像一位上了年纪的德国人。",
        "汽车、行人、栅栏和树篱在阳光下有了影子，被撞的车也有。",
        "新选项“流畅画面”：电脑太慢时，画面会稍微变柔和。",
        "汽车在地图边缘掉头，也不会再出现在别人身上。",
      ],
      de: [
        "Jedes Fahrzeug klingt anders: Kleinwagen, Sportwagen, Transporter, Bus und Elektrotaxi.",
        "Wer nach einem Unfall raucht, klingt jetzt wie ein älterer deutscher Mann.",
        "Autos, Leute, Zäune und Hecken werfen Schatten, und gerammte Autos behalten ihren.",
        "Neue Option „Flüssiges Bild“: Das Bild wird weicher, wenn der Computer zu langsam ist.",
        "Am Rand der Karte wenden die Autos, und keines erscheint mehr auf jemandem.",
      ],
    },
  },
  {
    version: "0.39.0",
    released: "2026-12-29T10:12:34Z",
    changes: [
      "Wasserburger Landstraße is busy: more cars in both directions, and more people around.",
      "Traffic lights take turns: one road drives while the other one waits.",
    ],
    texts: {
      hr: [
        "Na Wasserburger Landstraße je živo: više auta u oba smjera i više ljudi uokolo.",
        "Semafori se izmjenjuju: jedna cesta vozi, a druga čeka.",
      ],
      zh: [
        "Wasserburger Landstraße 热闹起来了：两个方向的车都更多，路上的人也更多。",
        "红绿灯轮流放行：一条路通行时，另一条路等待。",
      ],
      de: [
        "Auf der Wasserburger Landstraße ist viel los: mehr Autos in beide Richtungen, mehr Leute.",
        "Die Ampeln wechseln sich ab: Eine Straße fährt, die andere wartet.",
      ],
    },
  },
  {
    version: "0.38.0",
    released: "2026-12-29T06:41:13Z",
    changes: [
      "Play at night: press O and choose Night. Stars, moon, street lamps and windows shine.",
      "Take a standing car with F. Each type drives differently, and the police car is best.",
      "Race through the gates of three tracks, or walk up to a bicycle and ride it away.",
      "Caught by the police? Solve a times-table question, or start again on foot.",
      "Steeper ramps, grass and flowers, and a red line at the map edge that throws you back.",
    ],
    texts: {
      hr: [
        "Igraj noću: pritisni O i odaberi Noć. Sjaje zvijezde, mjesec, ulična svjetla i prozori.",
        "Tipkom F uzmi auto koji stoji. Svaki se vozi drukčije, a policijski je najbolji.",
        "Utrkuj se kroz vrata triju staza ili priđi biciklu i odvezi se na njemu.",
        "Uhvatila te policija? Riješi zadatak iz tablice množenja ili kreni ispočetka pješice.",
        "Strmije rampe, trava i cvijeće te crvena crta na rubu karte koja te baca natrag.",
      ],
      zh: [
        "夜间也能玩：按 O 选择“夜晚”。星星、月亮、路灯和窗户都会亮起来。",
        "按 F 开走停着的车。每种车开起来都不一样，警车最好。",
        "穿过三条赛道的门来比赛，或者走近一辆自行车，骑上就走。",
        "被警察抓到了？答对一道乘法题，否则就得步行从起点重新开始。",
        "坡道更陡，有了花草，地图边缘的红线会把你抛回去。",
      ],
      de: [
        "Spiel bei Nacht: Drück O und wähle Nacht. Sterne, Mond, Laternen und Fenster leuchten.",
        "Nimm mit F ein Auto, das steht. Jedes fährt sich anders, das Polizeiauto am besten.",
        "Fahr Rennen durch die Tore von drei Strecken, oder geh zu einem Fahrrad und fahr los.",
        "Von der Polizei erwischt? Löse eine Aufgabe aus dem Einmaleins, oder starte neu zu Fuß.",
        "Steilere Rampen, Gras und Blumen, und eine rote Linie am Kartenrand wirft dich zurück.",
      ],
    },
  },
  {
    version: "0.37.0",
    released: "2026-12-28T19:53:33Z",
    changes: [
      "Fences stop you on foot. Take the gate or a torn gap, or bounce over by pogo stick.",
      "People, dog walkers and police officers no longer walk through fences.",
      "A called car stops where it can drive away, also in a narrow yard.",
      "A subtitle says where somebody is whom you do not see.",
      "The soft shade below the bus lies flat on a ramp.",
    ],
    texts: {
      hr: [
        "Ograde te zaustavljaju kad hodaš. Prođi kroz vrata ili rupu, ili preskoči pogo štapom.",
        "Prolaznici, šetači pasa i policajci više ne prolaze kroz ograde.",
        "Pozvani auto stane ondje odakle može odvesti dalje, i u uskom dvorištu.",
        "Titl kaže gdje je onaj koga ne vidiš.",
        "Meka sjena ispod autobusa na rampi leži ravno na podlozi.",
      ],
      zh: [
        "步行时栅栏会挡住你。走大门或撞开的缺口，或者用弹跳杆跳过去。",
        "行人、遛狗的人和警察不再穿过栅栏。",
        "叫来的车会停在能开走的地方，在狭窄的院子里也一样。",
        "看不见说话的人时，字幕会告诉你他在哪个方向。",
        "公共汽车在坡道上时，下方柔和的阴影会贴着坡面。",
      ],
      de: [
        "Zäune halten dich zu Fuß auf. Nimm das Tor oder eine Lücke, oder spring mit dem Pogostab.",
        "Passanten, Leute mit Hund und Polizisten gehen nicht mehr durch Zäune.",
        "Das gerufene Auto hält dort, wo es wegfahren kann, auch im engen Hof.",
        "Ein Untertitel sagt, wo jemand ist, den du nicht siehst.",
        "Der weiche Schatten unter dem Bus liegt auf der Rampe glatt am Boden.",
      ],
    },
  },
  {
    version: "0.36.0",
    released: "2026-12-28T18:14:56Z",
    changes: [
      "The bicycle has the boost too: hold Shift and ride at up to 35 km/h.",
      "A driver who smokes after a crash really says it: “erstmal eene rochn”.",
      "Better Croatian, Chinese and Polish texts: more than 100 corrections.",
    ],
    texts: {
      hr: [
        "I bicikl ima turbo: drži Shift i vozi do 35 km/h.",
        "Vozač koji zapali nakon sudara to stvarno i kaže: „erstmal eene rochn”.",
        "Bolji hrvatski, kineski i poljski tekstovi: više od 100 ispravaka.",
      ],
      zh: [
        "自行车也能加速了：按住 Shift，最高可达 35 km/h。",
        "撞车后抽烟的司机真的会开口说：“erstmal eene rochn”。",
        "克罗地亚语、中文和波兰语文本更通顺了：修改了 100 多处。",
      ],
      de: [
        "Auch das Fahrrad hat den Turbo: Halte Shift und fahr bis zu 35 km/h.",
        "Wer nach einem Unfall raucht, sagt es jetzt wirklich: „erstmal eene rochn“.",
        "Bessere kroatische, chinesische und polnische Texte: über 100 Korrekturen.",
      ],
    },
  },
  {
    version: "0.35.0",
    released: "2026-12-28T08:19:13Z",
    changes: [
      "Look around while you drive: drag with the mouse or a finger. Hold Q to look back.",
      "Hedges give way also where a fence stands right behind them, and so does the fence.",
      "Jump into a hedge with the pogo stick: it breaks, and the neighbours complain.",
      "What's new speaks your language, and speech bubbles stay inside the picture.",
      "Larger splashes from the airplane, and soft shade below everybody, also far away.",
    ],
    texts: {
      hr: [
        "Gledaj oko sebe u vožnji: povuci mišem ili prstom. Drži Q za pogled unatrag.",
        "Živica popušta i ondje gdje je odmah iza nje ograda, a s njom i ta ograda.",
        "Skoči pogo štapom u živicu: ona se slomi, a susjedi se bune.",
        "Novosti su na tvom jeziku, a oblačići s govorom ostaju unutar slike.",
        "Baloni iz aviona jače prskaju, a ispod svih ljudi je meka sjena, i u daljini.",
      ],
      zh: [
        "开车时可以环顾四周：用鼠标或手指拖动。按住 Q 向后看。",
        "树篱后面紧挨着栅栏时也能冲过去，栅栏会一起倒下。",
        "踩着弹跳杆跳进树篱：树篱会被压坏，邻居会抱怨。",
        "“新内容”会用你的语言显示，对话气泡也不会超出画面。",
        "从飞机投下的气球溅起更大的水花，所有人脚下都有柔和的阴影，远处也有。",
      ],
      de: [
        "Schau dich beim Fahren um: Zieh mit Maus oder Finger. Halte Q für den Blick zurück.",
        "Hecken geben auch nach, wenn gleich dahinter ein Zaun steht, und der Zaun mit ihnen.",
        "Spring mit dem Pogostab in eine Hecke: Sie bricht, und die Nachbarn schimpfen.",
        "Neuigkeiten gibt es in deiner Sprache, und Sprechblasen bleiben ganz im Bild.",
        "Größere Platscher aus dem Flugzeug und weicher Schatten unter allen, auch weit weg.",
      ],
    },
  },
  {
    version: "0.34.0",
    released: "2026-12-28T04:18:25Z",
    changes: [
      "Drive the school bus from stop to stop: people get on, ride along and get off again.",
      "Hold Shift in the car, buggy, tank or bus for 5 s of boost. A gauge shows what is left.",
      "Press B: each vehicle has its own horn, the bicycle rings a bell, and people turn round.",
      "The streets fill as far as your computer has time for: up to 600 people and 30 cars.",
      "Traffic, people and dogs need about a quarter less computing time.",
    ],
    texts: {
      hr: [
        "Vozi školski autobus od stanice do stanice: ljudi ulaze, voze se s tobom i izlaze.",
        "Drži Shift u autu, buggyju, tenku ili autobusu za 5 s turba. Traka pokazuje ostatak.",
        "Pritisni B: svako vozilo ima svoju trubu, bicikl zvoni, a ljudi se okreću.",
        "Ulice se pune koliko tvoje računalo može: do 600 ljudi i 30 auta.",
        "Promet, ljudi i psi troše oko četvrtinu manje računalnog vremena.",
      ],
      zh: [
        "驾驶校车一站一站地开：乘客会上车、坐一段路，再下车。",
        "开汽车、沙滩车、坦克或校车时按住 Shift，可加速 5 秒。能量条显示还剩多少。",
        "按 B：每种车辆都有自己的喇叭声，自行车响的是车铃，路人会回头看。",
        "电脑性能越好，街道越热闹：最多 600 个行人和 30 辆汽车。",
        "车流、行人和狗占用的计算时间减少了大约四分之一。",
      ],
      de: [
        "Fahr den Schulbus von Halt zu Halt: Leute steigen ein, fahren mit und steigen aus.",
        "Halte Shift im Auto, Buggy, Panzer oder Bus für 5 s Turbo. Ein Balken zeigt den Rest.",
        "Drück B: Jedes Fahrzeug hat seine eigene Hupe, das Rad klingelt, und Leute sehen her.",
        "Die Straßen füllen sich, soweit dein Computer es schafft: bis zu 600 Leute und 30 Autos.",
        "Verkehr, Leute und Hunde brauchen etwa ein Viertel weniger Rechenzeit.",
      ],
    },
  },
  {
    version: "0.33.0",
    released: "2026-12-28T01:49:36Z",
    changes: [
      "Drive a school bus, or ride a bicycle with a cat on its rack. Press G to choose.",
      "Drop water and paint balloons from the airplane, and fire paint from the tank: press T.",
      "Speed checks at the street, up to ten police cars, and an officer who opens your tank.",
      "Twice the people and cars, dogs on a leash, jokes with subtitles, and fawns in the woods.",
      "English, Hrvatski, 中文 or Deutsch. Tap S to call the car, hold R for 3 s to repair it.",
    ],
    texts: {
      hr: [
        "Vozi školski autobus ili bicikl s mačkom na prtljažniku. Odaberi tipkom G.",
        "Bacaj balone s vodom i bojom iz aviona i pucaj bojom iz tenka: pritisni T.",
        "Kontrole brzine uz cestu, do deset policijskih auta i policajac koji otvara tvoj tenk.",
        "Dvostruko više ljudi i auta, psi na uzici, šale s titlovima i lanad u šumi.",
        "Engleski, hrvatski, kineski, njemački. Kratko pritisni S za auto, drži R 3 s za popravak.",
      ],
      zh: [
        "驾驶校车，或者骑后架上坐着一只猫的自行车。按 G 选择。",
        "从飞机上投下水气球和颜料气球，或用坦克发射颜料弹：按 T。",
        "街边有测速，最多十辆警车追你，还有会打开你坦克的警察。",
        "行人和汽车增加一倍，有拴着绳的狗、带字幕的玩笑，树林里还有小鹿。",
        "有英语、克罗地亚语、中文和德语。短按 S 叫车，按住 R 3 秒把车修好。",
      ],
      de: [
        "Fahr einen Schulbus oder ein Fahrrad mit einer Katze auf dem Gepäckträger. Wähle mit G.",
        "Wirf Wasser- und Farbballons aus dem Flugzeug und schieß im Panzer mit Farbe: Drück T.",
        "Blitzer an der Straße, bis zu zehn Polizeiautos und ein Polizist, der den Panzer öffnet.",
        "Doppelt so viele Leute und Autos, angeleinte Hunde, Witze mit Untertiteln, Kitze im Wald.",
        "Englisch, Kroatisch, Chinesisch, Deutsch. Tipp S fürs Auto, halte R 3 s zum Reparieren.",
      ],
    },
  },
  {
    version: "0.32.0",
    released: "2026-12-27T20:56:35Z",
    changes: [
      "The three school yards have open gates, courts, goals and climbing frames.",
      "The airplane is faster: 200 km/h, on a dial of its own up to 220.",
      "The big map has a shape for each kind of place, and it shows the bus stops.",
      "At 10 km/h every car breaks through a hedge.",
      "Higher ramps for longer jumps, with earth in front of the one behind a hole.",
    ],
  },
  {
    version: "0.31.0",
    released: "2026-12-27T15:29:15Z",
    changes: [
      "A clear summer day: sharper shadows, richer colours, and shade below cars and trees.",
      "A calm display: the street name in a small sign, and the keys in the help (H).",
      "Drivers honk for a reason. Each type of car has its own horn, and some flash their lights.",
      "Put stripes, hearts or a racing number on the car, the buggy and the tank.",
      "Fewer short stops, roofs with eaves and gutters, and a sharp picture after a zoom.",
    ],
  },
  {
    version: "0.30.0",
    released: "2026-12-26T13:36:14Z",
    changes: [
      "Cars fold where they are hit. With the tank you can drive over them and press them flat.",
      "Ram a tree and its bark is torn. After enough hits it leans and falls.",
      "The game starts without long stops, and the loading screen names each step.",
      "Far streets, crow shadows and tyre smoke are smooth, without dots or hard edges.",
      "Hedges and trees lose thin leaves and twigs instead of green blocks.",
    ],
  },
  {
    version: "0.29.0",
    released: "2026-12-25T23:21:47Z",
    changes: [
      "Traffic, parked cars and taxis look real: eight types with glass, seats and number plates.",
      "Cars and the tank leave tracks on grass and lawns, and the tracks fade after a while.",
      "Driving is smoother, with far fewer short stops after a crash or when you call your car.",
      "The game loads less data: the map files are 17 % smaller.",
      "The FPS box and the touch buttons below it no longer move.",
    ],
  },
  {
    version: "0.28.0",
    released: "2026-12-25T14:55:57Z",
    changes: [
      "The game runs much more smoothly, with up to 60 pictures per second.",
      "An error in one part, a missing file or a lost picture no longer ends the game.",
      "Set the text size from 80 to 200 %. The new FPS box shows the last 10 seconds as a graph.",
      "When the police beat you up, you now answer with many new excuses and silly remarks.",
      "The big map zooms without a hitch, and nobody is pushed into a house any more.",
    ],
  },
  {
    version: "0.27.0",
    released: "2026-12-24T21:55:50Z",
    changes: [
      "Drift with the handbrake and hold the slide. Find ten wooden ramps and jump.",
      "Crows live on the sports ground. Press E to throw peanuts; soon they trust you.",
      "The engine, the gear lever and the handbrake have real, recorded sounds.",
      "Crashes push cars by their weight. Drivers get out, complain and drive on.",
      "A new bridge crosses the railway on Schmuckerweg.",
    ],
  },
  {
    version: "0.25.0",
    released: "2026-12-24T14:49:25Z",
    changes: [
      "Press E at a house door and walk in. Every house has its own rooms, always the same.",
      "The town grows: the Feldbergschule, its sports ground and 1 km around it.",
      "Leave the airplane in the air and glide down with a parachute.",
      "On foot, press S twice and your car comes to you.",
    ],
  },
  {
    version: "0.24.0",
    released: "2026-12-24T13:13:08Z",
    changes: [
      "Up to four police cars chase you, and officers beat you up as in a cartoon.",
      "M opens a big map: click a goal and follow the route. The small map turns with you.",
      "The sound is on U now, because M opens the map.",
      "A speedometer shows your speed, gear and kilometres, also in the airplane.",
      "The game runs more smoothly while you drive and fly, and cars wait when you come.",
    ],
  },
  {
    version: "0.23.0",
    released: "2026-12-23T22:02:02Z",
    changes: [
      "Press G for a vehicle: the red car, an offroad buggy or a tank, in ten colours.",
      "Up to 200 people walk the sidewalks, alone, in pairs and in groups.",
      "Hedges have leaves, fences have boards or wire, and trees fall beside the car.",
      "Parked cars slide when you hit them, and the traffic finds its way round.",
      "Doors, steps and shop signs sit right on every house.",
    ],
  },
  {
    version: "0.22.0",
    released: "2026-12-23T13:38:58Z",
    changes: [
      "Houses have real plaster, brick, wood and roof tiles, and windows with frames.",
      "Fences, hedges, trees and benches break when you hit them. Only houses hold.",
      "The police drive round queues, over the sidewalk and into yards to reach you.",
      "The game loads a little less data.",
    ],
  },
  {
    version: "0.21.0",
    released: "2026-12-23T11:50:55Z",
    changes: [
      "Fly a toy airplane. Press V to take off and V again to land.",
      "Walls, trees and the ground stop the airplane. You no longer fly through them.",
      "The car holds the road in fast bends and brakes the same at every speed.",
      "A slide builds up slowly, and you can catch it. Space still starts a drift.",
    ],
  },
  {
    version: "0.20.0",
    released: "2026-12-23T00:34:36Z",
    changes: [
      "Traffic lights are bigger and brighter, with a white edge.",
      "The map marks each junction with traffic lights. Press N, or tap Map on a phone.",
      "Drive at people and hear what the young shout, such as Six seven! or Digga, was?!",
    ],
  },
  {
    version: "0.19.0",
    released: "2026-12-22T19:45:03Z",
    changes: [
      "What's new: every release with its date and time. Press L, or open it from the help.",
    ],
  },
  {
    version: "0.18.0",
    released: "2026-12-22T17:42:52Z",
    changes: [
      "Fetch bread, groceries or medicine against the clock. Press E at your start place.",
      "Get points for each errand and beat your own best results.",
      "A violet way on the map and a violet beam in the street show the next stop.",
      "Stand still next to a pedestrian: they may ask you to take a lunch box to a school.",
      "Drive to one of seven car repair shops and press C, or tap Paint, for a new colour.",
    ],
  },
  {
    version: "0.17.0",
    released: "2026-12-22T14:49:32Z",
    changes: [
      "Hit four cars, signs, lamps or traffic lights in 30 seconds and the police chase you.",
      "Get away from the police, or they hold your car for five seconds.",
      "Press O for the options: turn police chases or car damage off.",
      "On a phone held sideways, the repair button no longer covers other buttons.",
    ],
  },
  {
    version: "0.16.0",
    released: "2026-12-22T01:21:30Z",
    changes: [
      "A second area to explore: 1 km around the Markgrafenschule.",
      "A map shows the streets around you. Press N, or tap Map on a phone.",
      "Press I to see who made the game, the project address and the libraries.",
    ],
  },
  {
    version: "0.15.0",
    released: "2026-12-21T17:02:45Z",
    changes: [
      "Bicycle stands and yellow post boxes stand at their real places.",
      "Cars park at the kerb where the street leaves room, and traffic keeps clear of them.",
      "A car that you send flying can knock over posts at the roadside.",
    ],
  },
  {
    version: "0.14.0",
    released: "2026-12-21T04:09:29Z",
    changes: [
      "Houses have front doors, garage doors, shutters, balconies, chimneys and dormers.",
      "Ram a traffic car hard from the side: it flies, rolls over and can land on its roof.",
      "Signs, lamps and traffic lights bend at the first hit and fall at the second.",
      "The car slides and leans in bends, with new engine and tyre sounds.",
      "Press J for a pogo stick: hold Space to jump 2.5 m high. Press H for the help.",
    ],
  },
  {
    version: "0.13.0",
    released: "2026-12-20T21:39:39Z",
    changes: [
      "Press P on foot for a picnic with the two cats, even in the middle of the street.",
      "Crashes dent the car where it was hit, break windows and tear off doors and bumpers.",
      "Hard hits bend the wheels, and walls scratch the paint. Hold R to repair it all.",
      "Thirteen kinds of trees, with needle trees in the gardens too.",
    ],
  },
  {
    version: "0.12.0",
    released: "2026-12-17T09:24:59Z",
    changes: [
      "A real sky with haze, houses with windows, and textures on roofs and ground.",
      "Streets have markings, lamps, benches, hedges and bus stops.",
      "Traffic lights work, and the traffic cars stop at red.",
      "Two speed traps flash red when you drive past faster than 50 km/h.",
      "Pedestrians always jump aside in time and shout at you.",
    ],
  },
  {
    version: "0.11.0",
    released: "2026-12-16T15:15:22Z",
    changes: [
      "Play on phones and tablets: a stick to move, a drag to look and big buttons.",
      "Hear the engine, the brakes, your footsteps and car horns. Press M to mute.",
      "New trees and bushes with real-looking leaves and needles.",
      "Hold R to repair the car.",
      "The box at the top shows the frames per second.",
    ],
  },
  {
    version: "0.10.0",
    released: "2026-12-16T12:47:06Z",
    changes: [
      "Real streets with asphalt, kerbs, sidewalks and zebra crossings.",
      "Two cats follow you on foot: a chubby red one and a skinny white one.",
      "Traffic cars pass a car that blocks their lane when the other lane is free.",
      "Pedestrians jump aside, stop to look at a crash and wave at you.",
      "The car speeds up twice as fast on the street as on other ground.",
    ],
  },
  {
    version: "0.8.0",
    released: "2026-12-15T23:04:59Z",
    changes: [
      "The car reaches 200 km/h and has six gears.",
      "Crashes dent the car and cost health. At 0 % it explodes, and you get a new one.",
      "Traffic cars drive through the streets and take turns at junctions.",
      "Pedestrians walk along the streets.",
    ],
  },
  {
    version: "0.5.0",
    released: "2026-12-15T21:04:24Z",
    changes: [
      "Blue and white street-name signs stand at the junctions, as in Munich.",
      "The box at the top names the street you are on.",
      "You walk, run and turn more naturally.",
    ],
  },
  {
    version: "0.4.0",
    released: "2026-12-15T10:13:36Z",
    changes: [
      "Drive the red car: press F next to it to get in, and F to get out.",
      "Walls and tree trunks stop the car.",
      "New trees that show more detail when you come close.",
      "The Sources button lists where the map data comes from.",
    ],
  },
  {
    version: "0.3.0",
    released: "2026-12-15T08:38:26Z",
    changes: [
      "Walk through the area with W, A, S and D. Hold Shift to run.",
      "Houses and tree trunks stop you.",
      "Press V to fly, and V again to walk.",
    ],
  },
  {
    version: "0.2.0",
    released: "2026-12-14T15:04:36Z",
    changes: [
      "First preview: the real houses, ground and trees 1 km around the Turnerschule.",
      "Fly over the area with W, A, S and D. Drag to look around.",
    ],
  },
];
