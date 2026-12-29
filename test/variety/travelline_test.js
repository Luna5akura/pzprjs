var assert = require("assert");

var pzpr = require("../../");

describe("Variety:travelline", function() {
	it("edits yajilin clue numbers through zero by mouse clicks", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("travel-yajilin");

		var cell = puzzle.board.getc(1, 1);

		puzzle.mouse.inputPath("left", 1, 1);
		assert.equal(cell.qnum, 14);
		assert.equal(cell.qnum2, 0);

		puzzle.mouse.inputPath("left", 1, 1);
		assert.equal(cell.qnum2, 1);

		puzzle.mouse.inputPath("right", 1, 1);
		assert.equal(cell.qnum2, 0);

		puzzle.mouse.inputPath("right", 1, 1);
		assert.equal(cell.qnum, -1);
		assert.equal(cell.qnum2, -1);
		assert.equal(cell.qdir, 0);
	});

	it("clears a slither cross before placing a divide clue on the same point", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var cross = puzzle.board.getx(0, 0);

		puzzle.mouse.setInputMode("travel-slither");
		puzzle.mouse.inputPath("left", 0, 0);
		assert.equal(cross.qnum, 0);

		puzzle.mouse.setInputMode("clear");
		puzzle.mouse.inputPath("left", 0, 0);
		assert.equal(cross.qnum, -1);

		puzzle.mouse.setInputMode("travel-div2");
		puzzle.mouse.inputPath("left", 0, 0);
		assert.equal(cross.qnum, 12);
	});

	it("places a directed clue as soon as a drag starts from an empty cell", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var mouse = puzzle.mouse;
		mouse.setInputMode("travel-yajilin");
		var cell = puzzle.board.getc(1, 1);

		mouse.mousereset();
		mouse.btn = "left";
		mouse.inputPoint.init(1, 1);
		mouse.mousestart = true;
		mouse.inputDirectedClue();

		assert.equal(cell.qnum, 14);
		assert.equal(cell.qnum2, 0);

		mouse.inputPoint.init(3, 1);
		mouse.mousestart = false;
		mouse.mousemove = true;
		mouse.inputDirectedClue();

		assert.equal(cell.qdir, cell.RT);
	});

	it("supports keyboard number entry on cross clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("travel-slither");
		puzzle.mouse.inputPath("left", 2, 2);
		var cross = puzzle.board.getx(2, 2);

		assert.equal(puzzle.cursor.bx, 2);
		assert.equal(puzzle.cursor.by, 2);
		puzzle.key.inputKeys("4");
		assert.equal(cross.qnum, 4);

		puzzle.key.inputKeys("BS");
		assert.equal(cross.qnum, -1);
	});

	it("creates slither, yajilin, castle wall, and order clues from keyboard based on the active input mode", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var board = puzzle.board;
		var cross = board.getx(2, 2);
		var cell = board.getc(1, 1);

		puzzle.mouse.setInputMode("travel-slither");
		puzzle.mouse.inputPath("left", 2, 2);
		puzzle.key.inputKeys("3");
		assert.equal(cross.qnum, 3);

		puzzle.mouse.setInputMode("travel-yajilin");
		puzzle.mouse.inputPath("left", 1, 1);
		cell.setQnum(-1);
		cell.setQnum2(-1);
		cell.setQdir(0);
		puzzle.key.inputKeys("4");
		assert.equal(cell.qnum, 14);
		assert.equal(cell.qnum2, 4);

		puzzle.mouse.setInputMode("travel-cw");
		puzzle.key.inputKeys("2");
		assert.equal(cell.qnum, 15);
		assert.equal(cell.qnum2, 2);

		puzzle.mouse.setInputMode("travel-order");
		puzzle.key.inputKeys("1");
		assert.equal(cell.qnum, 16);
		assert.equal(cell.qnum2, 1);
	});

	it("supports keyboard number entry on directed and order clues after selecting the cell", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var cell = puzzle.board.getc(1, 1);

		puzzle.mouse.setInputMode("travel-yajilin");
		puzzle.mouse.inputPath("left", 1, 1);
		assert.equal(puzzle.cursor.bx, 1);
		assert.equal(puzzle.cursor.by, 1);

		puzzle.key.inputKeys("3");
		assert.equal(cell.qnum, 14);
		assert.equal(cell.qnum2, 3);

		puzzle.key.inputKeys("c");
		puzzle.key.inputKeys("1");
		assert.equal(cell.qnum, 15);
		assert.equal(cell.qnum2, 1);

		puzzle.key.inputKeys("r");
		puzzle.key.inputKeys("2");
		assert.equal(cell.qnum, 16);
		assert.equal(cell.qnum2, 2);
	});

	it("keeps order text separate from Masyu-style dot graphics", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var cell = puzzle.board.getc(1, 1);
		var graphic = puzzle.painter;
		var hidden = [];
		var disptextVid = null;
		var context = {
			vid: "",
			vhide: function() {
				hidden.push(this.vid);
			},
			shapeCircle: function() {}
		};
		var originalVinc = graphic.vinc;
		var originalDisptext = graphic.disptext;
		graphic.context = context;
		graphic.range = { cells: [cell] };
		graphic.cw = 36;
		graphic.bw = 18;
		graphic.bh = 18;
		graphic.vinc = function() {
			return this.context;
		};
		graphic.disptext = function() {
			disptextVid = this.context.vid;
		};

		cell.setQnum(4);
		graphic.drawCellClues();
		cell.setQnum(8);
		graphic.drawCellClues();
		assert.equal(hidden.indexOf("c_order_" + cell.id) >= 0, true);

		hidden = [];
		cell.setQnum(16);
		cell.setQnum2(0);
		graphic.drawCellClues();
		assert.equal(disptextVid, "c_order_" + cell.id);

		hidden = [];
		cell.setQnum(8);
		graphic.drawCellClues();
		assert.equal(hidden.indexOf("c_order_" + cell.id) >= 0, true);

		graphic.vinc = originalVinc;
		graphic.disptext = originalDisptext;
	});

	it("accepts multi-digit clue input until it exceeds the board cell count", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/3");
		puzzle.setMode("edit");
		var cell = puzzle.board.getc(1, 1);

		puzzle.mouse.setInputMode("travel-yajilin");
		puzzle.mouse.inputPath("left", 1, 1);
		puzzle.key.inputKeys("1", "2");
		assert.equal(cell.qnum, 14);
		assert.equal(cell.qnum2, 12);

		puzzle.key.inputKeys("3");
		assert.equal(cell.qnum2, 3);
	});

	it("toggles a not-passed auxiliary cell mark in play mode", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("play");
		puzzle.mouse.setInputMode("subcross");
		var cell = puzzle.board.getc(1, 1);

		puzzle.mouse.inputPath("left", 1, 1);
		assert.equal(cell.qsub, 2);

		puzzle.mouse.inputPath("left", 1, 1);
		assert.equal(cell.qsub, 0);
	});

	it("exports and reloads URL with custom clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var board = puzzle.board;

		board.cell[0].setQnum(14);
		board.cell[0].setQdir(board.cell[0].RT);
		board.cell[0].setQnum2(1);
		board.cell[0].setFloorFlag(32);

		board.cell[1].setQnum(15);
		board.cell[1].setQdir(board.cell[1].DN);
		board.cell[1].setQnum2(2);

		board.cell[2].setQnum(16);
		board.cell[2].setQnum2(3);
		board.cell[2].setQdir(0);

		board.cell[3].setQues(1 | 4 | 16);
		board.cell[4].setQues(2 | 8);

		board.cross[0].setQnum(2);
		board.cross[1].setQnum(11);

		board.getb(2, 1).setQues(1);
		board.getb(3, 2).setQues(2);
		board.getb(4, 1).setQues(3);

		board.arrowin.set(board.getb(0, 3));
		board.arrowout.set(board.getb(6, 5));

		var url = puzzle.getURL();
		var reloaded = new pzpr.Puzzle().open(url);
		var board2 = reloaded.board;

		assert.equal(board2.cell[0].qnum, 14);
		assert.equal(board2.cell[0].qdir, board2.cell[0].RT);
		assert.equal(board2.cell[0].qnum2, 1);
		assert.equal(board2.cell[0].isBar(), true);

		assert.equal(board2.cell[1].qnum, 15);
		assert.equal(board2.cell[1].qdir, board2.cell[1].DN);
		assert.equal(board2.cell[1].qnum2, 2);

		assert.equal(board2.cell[2].qnum, 16);
		assert.equal(board2.cell[2].qnum2, 3);

		assert.equal(board2.cell[3].ques, 1 | 4 | 16);
		assert.equal(board2.cell[4].ques, 2 | 8);

		assert.equal(board2.cross[0].qnum, 2);
		assert.equal(board2.cross[1].qnum, 11);

		assert.equal(board2.getb(2, 1).ques, 1);
		assert.equal(board2.getb(3, 2).ques, 2);
		assert.equal(board2.getb(4, 1).ques, 3);

		assert.equal(board2.arrowin.getid(), board.arrowin.getid());
		assert.equal(board2.arrowout.getid(), board.arrowout.getid());
	});

	it("reads legacy URL extras and re-exports all clues in a compact URL", function() {
		var legacy =
			"travelline/5/4/8000000i4u7/0.b+2.r/0.0+4.1+8.2+c.3+g.4+k.a+o.b+s.c/" +
			"0.y.4.0+1.c.1.1f+2.o.bo/0.f.1r/ba2.4+1c.3/c0.4/16";
		var puzzle = new pzpr.Puzzle().open(legacy);
		var url = puzzle.getURL();
		assert(url.split("?")[1].length < legacy.length / 2);
		assert(/^Z[A-Za-z0-9_-]+$/.test(pzpr.parser.parseURL(url).body));
		var reloaded = new pzpr.Puzzle().open(url);
		var bd = reloaded.board;
		assert.deepStrictEqual(
			[bd.border[0].ques, bd.border[1].ques, bd.border[2].ques],
			[3, 1, 2]
		);
		assert.equal(bd.border[2].qnum, bd.border[2].RT);
		assert.equal(bd.border[48].qnum, bd.border[48].LT);
		assert.equal(bd.cell[0].ques, 63);
		assert.equal(bd.cell[0].qnum2, 0);
		assert.equal(bd.cell[1].qnum2, 51);
		assert.equal(bd.cell[2].qnum2, 420);
		assert.equal(bd.arrowin.getc().id, 0);
		assert.equal(bd.arrowin.getdir(), bd.cell[0].RT);
		assert.equal(bd.arrowout.getid(), 47);
		[0, 1, 2, 3, 4, 11, 12, 13].forEach(function(value, i) {
			assert.equal(bd.cross[i * 4].qnum, value);
		});
		assert.equal(reloaded.getFileData(), puzzle.getFileData());
		assert.equal(reloaded.getURL(), url);
	});

	it("loads pre-extras floor codes and URLs predating boundary arrows", function() {
		var old = new pzpr.Puzzle().open("travelline/5/1/012569/0/2");
		[32, 1, 2, 4, 8].forEach(function(flag, i) {
			assert.equal(old.board.cell[i].ques, flag);
			assert.equal(old.board.cell[i].qnum, -1);
		});
		var legacy =
			"travelline/4/4/000000v/-/-/-/0.f.1+1.f.1+3.f.1+5.f.1+6.f.1+8.f.1+b.f.1+c.f.1+d.f.1/0/2";
		var puzzle = new pzpr.Puzzle().open(legacy);
		assert.equal(pzpr.parser.parseURL(puzzle.getURL()).body, "ZrWnAA");
		assert.equal(
			new pzpr.Puzzle().open("travelline/4/4/ZrWnAA").getFileData(),
			puzzle.getFileData()
		);
	});

	it("skips empty layers and packs sparse, repeated and sequential clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/20/20");
		var bd = puzzle.board;
		assert.equal(pzpr.parser.parseURL(puzzle.getURL()).body, "ZA");
		bd.border[759].setQues(3);
		bd.cross[440].setQnum(0);
		bd.cell[399].setFloorFlag(16);
		assert(pzpr.parser.parseURL(puzzle.getURL()).body.length < 20);
		[false, true].forEach(function(byColumn) {
			for (var i = 0; i < bd.cell.length; i++) {
				bd.cell[i].ques = i < 300 ? 9 : 0;
				bd.cell[i].qnum = 16;
				bd.cell[i].qnum2 = byColumn ? (i % 20) * 20 + Math.floor(i / 20) : i;
			}
			bd.cell[201].qnum2 = 777;
			var url = puzzle.getURL();
			assert(pzpr.parser.parseURL(url).body.length < 40);
			var reloaded = new pzpr.Puzzle().open(url);
			assert.equal(reloaded.getFileData(), puzzle.getFileData());
			assert.equal(reloaded.getURL(), url);
		});
	});

	it("keeps answers and pencil marks out of compact problem links", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/2/3");
		puzzle.board.cell[0].setQnum(14);
		puzzle.board.cell[0].setQnum2(0);
		var url = puzzle.getURL();
		puzzle.board.cell[1].setQsub(2);
		puzzle.board.border[0].setLine();
		puzzle.board.border[1].setPeke();
		assert.equal(puzzle.getURL(), url);
		var restored = new pzpr.Puzzle().open(url).board;
		assert.equal(restored.cell[0].qdir, 0);
		assert.equal(restored.cell[0].qnum2, 0);
		assert.equal(restored.arrowout.getid(), puzzle.board.arrowout.getid());
	});

	it("keeps mixed border clues compact on a dense country map", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/20/20");
		var borders = puzzle.board.border;
		for (var i = 1; i < borders.length && borders[i].inside; i += 2) {
			borders[i].ques = 1;
		}
		var length = puzzle.getURL().length;
		borders[0].ques = 2;
		borders[2].ques = 3;
		var url = puzzle.getURL();
		assert(url.length < length + 10);
		var reloaded = new pzpr.Puzzle().open(url);
		assert.equal(reloaded.getFileData(), puzzle.getFileData());
	});

	it("rejects a truncated or invalid compact URL", function() {
		["ZrWnAA!", "ZrWnA", "ZAA"].forEach(function(body) {
			assert.throws(function() {
				new pzpr.Puzzle().open("travelline/4/4/" + body);
			}, /Travel Line/);
		});
	});

	it("covers every clue in the rules and loads both example paths", function() {
		var rules, sample;
		var debug = {
			addRules: function(pid, data) {
				rules = data;
			},
			addDebugData: function(pid, data) {
				sample = data;
			}
		};
		var file = require.resolve("../../dist/js/pzpr-samples/travelline.js");
		require("vm").runInNewContext(require("fs").readFileSync(file, "utf8"), {
			ui: { debug: debug }
		});
		var puzzle = new pzpr.Puzzle().open("travelline/" + sample.url);
		var modes = puzzle.mouse.inputModes.edit.filter(function(mode) {
			return mode !== "clear" && mode !== "info-line";
		});
		assert.equal(rules.length, 3);
		rules.forEach(function(language) {
			var groups = language.rules.clues;
			var keys = [];
			Object.keys(groups).forEach(function(group) {
				Object.keys(groups[group]).forEach(function(mode) {
					var clue = groups[group][mode];
					assert(clue[0] && clue[1], mode);
					keys.push(mode);
				});
			});
			assert.deepStrictEqual(keys.sort(), modes.slice().sort());
		});
		sample.failcheck.forEach(function(example) {
			var path = new pzpr.Puzzle().open(example[1]);
			assert.equal(path.check(true)[0], example[0]);
			assert.equal(path.getURL(), puzzle.getURL());
		});
	});

	it("edits and round-trips boundary arrow clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("travel-boundary-arrow");

		var top = puzzle.board.getb(1, 0);
		puzzle.mouse.inputPath("left", 1, 0);
		assert.equal(top.qnum, top.DN);
		puzzle.mouse.inputPath("left", 1, 0);
		assert.equal(top.qnum, top.UP);

		var bottom = puzzle.board.getb(5, 6);
		bottom.setQnum(bottom.UP);

		var reloaded = new pzpr.Puzzle().open(puzzle.getURL());
		assert.equal(reloaded.board.getb(1, 0).qnum, reloaded.board.getb(1, 0).UP);
		assert.equal(reloaded.board.getb(5, 6).qnum, reloaded.board.getb(5, 6).UP);

		puzzle.mouse.inputPath("right", 1, 0);
		assert.equal(top.qnum, -1);
	});

	it("hits boundary arrows across each boundary segment", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("travel-boundary-arrow");

		var cases = [
			[puzzle.board.getb(1, 0), 1.5, 0, puzzle.board.getb(1, 0).DN],
			[puzzle.board.getb(1, 6), 1.5, 6, puzzle.board.getb(1, 6).UP],
			[puzzle.board.getb(0, 1), 0, 1.5, puzzle.board.getb(0, 1).RT],
			[puzzle.board.getb(6, 1), 6, 1.5, puzzle.board.getb(6, 1).LT]
		];

		for (var i = 0; i < cases.length; i++) {
			var item = cases[i];
			puzzle.mouse.inputPath("left", item[1], item[2]);
			assert.equal(item[0].qnum, item[3]);
		}
	});

	it("edits one boundary arrow per center-to-center drag", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("travel-boundary-arrow");

		puzzle.mouse.inputPath("left", 1, 1, 5, 1);
		assert.equal(puzzle.board.getb(2, 1).qnum, puzzle.board.getb(2, 1).RT);
		assert.equal(puzzle.board.getb(4, 1).qnum, -1);

		puzzle.mouse.inputPath("left", 1, 1, 3, 1);
		assert.equal(puzzle.board.getb(2, 1).qnum, -1);

		puzzle.mouse.inputPath("left", 1, 1, 5, 1);
		assert.equal(puzzle.board.getb(2, 1).qnum, puzzle.board.getb(2, 1).RT);

		puzzle.mouse.inputPath("left", 5, 1, 1, 1);
		assert.equal(puzzle.board.getb(2, 1).qnum, puzzle.board.getb(2, 1).RT);
		assert.equal(puzzle.board.getb(4, 1).qnum, puzzle.board.getb(4, 1).LT);

		var reloaded = new pzpr.Puzzle().open(puzzle.getURL());
		assert.equal(reloaded.board.getb(2, 1).qnum, reloaded.board.getb(2, 1).RT);
		assert.equal(reloaded.board.getb(4, 1).qnum, reloaded.board.getb(4, 1).LT);
	});

	it("checks boundary arrow direction against the in-to-out route", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var board = puzzle.board;
		var checker = puzzle.checker;
		var path = [0, 3, 4, 5, 2];

		board.arrowin.set(board.getb(0, 1));
		board.arrowout.set(board.getb(6, 1));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		board.getb(1, 0).setQnum(board.getb(1, 0).DN);
		for (var i = 1; i < path.length; i++) {
			var from = board.cell[path[i - 1]];
			var to = board.cell[path[i]];
			board.getb((from.bx + to.bx) >> 1, (from.by + to.by) >> 1).setLine();
		}

		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkBoundaryArrows();
		assert.equal(checker.failcode.length, 0);

		board.getb(1, 0).setQnum(board.getb(1, 0).UP);
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkBoundaryArrows();
		assert.equal(checker.failcode[0], "tlBoundaryArrow");
	});

	it("checks internal boundary arrow direction against the in-to-out route", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var board = puzzle.board;
		var path = [0, 3, 4, 5, 2];

		board.arrowin.set(board.getb(0, 1));
		board.arrowout.set(board.getb(6, 1));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		for (var i = 1; i < path.length; i++) {
			var from = board.cell[path[i - 1]];
			var to = board.cell[path[i]];
			board.getb((from.bx + to.bx) >> 1, (from.by + to.by) >> 1).setLine();
		}

		var border = board.getb(2, 3);
		border.setQnum(border.RT);
		var checker = puzzle.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkBoundaryArrows();
		assert.equal(checker.failcode.length, 0);

		border.setQnum(border.LT);
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkBoundaryArrows();
		assert.equal(checker.failcode[0], "tlBoundaryArrow");
	});

	it("counts other yajilin clue cells and skips bars in a yajilin ray", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;

		board.arrowin.set(board.getb(1, 4));
		board.arrowout.set(board.getb(7, 4));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		board.getb(2, 3).setLine();
		board.getb(4, 3).setLine();
		board.getb(6, 3).setLine();

		board.cell[0].setQnum(14);
		board.cell[0].setQdir(board.cell[0].RT);
		board.cell[0].setQnum2(2);

		board.cell[1].setFloorFlag(32);

		board.cell[2].setQnum(14);
		board.cell[2].setQdir(board.cell[2].RT);
		board.cell[2].setQnum2(1);

		var checker = puzzle.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkYajilinClues();
		assert.equal(checker.failcode[0], undefined);
	});

	it("allows the travel line to pass through a yajilin clue cell", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/1");
		var board = puzzle.board;

		board.arrowin.set(board.getb(0, 1));
		board.arrowout.set(board.getb(6, 1));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		board.getb(2, 1).setLine();
		board.getb(4, 1).setLine();

		board.cell[1].setQnum(14);
		board.cell[1].setQdir(board.cell[1].RT);
		board.cell[1].setQnum2(0);

		assert.equal(board.cell[1].noLP(), false);

		var checker = puzzle.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkYajilinClues();
		assert.equal(checker.failcode[0], undefined);
	});

	it("does not require the path to visit every ordinary cell", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/2");
		var board = puzzle.board;

		board.arrowin.set(board.getb(0, 1));
		board.arrowout.set(board.getb(6, 1));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		board.getb(2, 1).setLine();
		board.getb(4, 1).setLine();

		assert.equal(puzzle.check(false).complete, true);
	});

	it("allows a start or goal arrow to sit on a bar cell and relocates it when the bar is cleared", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var board = puzzle.board;
		var startBorder = board.getb(3, 0);
		var goalBorder = board.getb(5, 6);
		var startCell = board.getc(3, 1);

		board.arrowin.set(startBorder);
		board.arrowout.set(goalBorder);
		startCell.setFloorFlag(32);

		assert.equal(board.isBarEndpointCell(startCell), true);

		startBorder.setLine();
		board.getb(2, 1).setLine();
		var checker = puzzle.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkNoLineOnBar();
		assert.equal(checker.failcode[0], undefined);

		var oldStartId = board.arrowin.getid();
		var oldGoalId = board.arrowout.getid();
		startCell.setQnum(-1);
		board.relocateEndpointsFromClearedBar(startCell);

		assert.notEqual(board.arrowin.getid(), oldStartId);
		assert.equal(board.arrowout.getid(), oldGoalId);
		assert.equal(board.getEntryCell(board.arrowin).isBar(), false);
	});

	it("keeps a first-column downward IN endpoint valid when reducing the left edge", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var board = puzzle.board;

		board.arrowin.set(board.getb(1, 0));
		assert.equal(board.arrowin.getdir(), board.arrowin.getb().DN);

		board.operate("reducelt");

		assert.equal(board.cols, 2);
		assert.equal(board.arrowin.onborder(), true);
		assert.equal(board.arrowin.bx, 1);
		assert.equal(board.arrowin.by, 0);
		assert.equal(board.arrowin.getdir(), board.arrowin.getb().DN);
		assert.equal(board.arrowin.getb().isnull, false);
	});

	it("accepts short drag gestures when placing internal bar endpoints", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		puzzle.setMode("edit");
		var board = puzzle.board;
		var startBar = board.getc(3, 3);
		var goalBar = board.getc(7, 3);

		startBar.setFloorFlag(32);
		goalBar.setFloorFlag(32);
		puzzle.mouse.setInputMode("arrow");
		puzzle.mouse.inputPath("left", 3, 3, 5, 3);
		assert.equal(board.arrowin.getc(), startBar);

		puzzle.mouse.inputPath("left", 5, 3, 7, 3);
		assert.equal(board.arrowout.getc(), goalBar);
	});

	it("supports internal bar cells as true start and goal endpoints", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/1");
		var board = puzzle.board;
		var startCell = board.getc(3, 1);
		var goalCell = board.getc(5, 1);

		startCell.setFloorFlag(32);
		goalCell.setFloorFlag(32);
		board.arrowin.set(startCell, startCell.RT);
		board.arrowout.set(goalCell, goalCell.RT);
		board.getb(4, 1).setLine();

		assert.equal(board.arrowin.oncell(), true);
		assert.equal(board.arrowout.oncell(), true);
		assert.equal(board.getStartCell(), startCell);
		assert.equal(board.getGoalCell(), goalCell);
		var checker = puzzle.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkStartGoalDegree();
		checker.checkNoDeadendExceptSG();
		checker.checkTravelPath();
		assert.equal(checker.failcode[0], undefined);
	});

	it("exports and reloads bar endpoints in URLs with their directions", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;
		var startBar = board.getc(3, 3);
		var goalBar = board.getc(7, 3);

		startBar.setFloorFlag(32);
		goalBar.setFloorFlag(32);
		board.arrowin.set(startBar, startBar.RT);
		board.arrowout.set(goalBar, goalBar.LT);

		var url = puzzle.getURL();
		var reloaded = new pzpr.Puzzle().open(url);
		var board2 = reloaded.board;

		assert.equal(board2.arrowin.oncell(), true);
		assert.equal(board2.arrowin.getc().id, startBar.id);
		assert.equal(board2.arrowin.getdir(), startBar.RT);
		assert.equal(board2.arrowout.oncell(), true);
		assert.equal(board2.arrowout.getc().id, goalBar.id);
		assert.equal(board2.arrowout.getdir(), goalBar.LT);
	});

	it("clears old border arrows when endpoints move onto bar cells", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;
		var oldIn = board.arrowin.getb();
		var oldOut = board.arrowout.getb();
		var inBar = board.getc(3, 1);
		var outBar = board.getc(7, 1);

		inBar.setFloorFlag(32);
		outBar.setFloorFlag(32);
		board.arrowin.set(inBar, inBar.DN);
		board.arrowout.set(outBar, outBar.UP);

		assert.equal(oldIn.qdir, 0);
		assert.equal(oldOut.qdir, 0);

		var reloaded = new pzpr.Puzzle().open(puzzle.getURL());
		assert.equal(reloaded.board.getb(oldIn.bx, oldIn.by).qdir, 0);
		assert.equal(reloaded.board.getb(oldOut.bx, oldOut.by).qdir, 0);
	});

	it("places internal start and goal arrows by dragging across a bar cell", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("arrow");
		var board = puzzle.board;
		var startBar = board.getc(3, 3);
		var goalBar = board.getc(7, 3);

		startBar.setFloorFlag(32);
		goalBar.setFloorFlag(32);

		puzzle.mouse.inputPath("left", 3, 3, 5, 3);
		assert.equal(board.arrowin.oncell(), true);
		assert.equal(board.arrowin.getc(), startBar);
		assert.equal(board.arrowin.getdir(), startBar.RT);

		puzzle.mouse.inputPath("left", 5, 3, 7, 3);
		assert.equal(board.arrowout.oncell(), true);
		assert.equal(board.arrowout.getc(), goalBar);
		assert.equal(board.arrowout.getdir(), goalBar.RT);
	});

	it("anchors bar endpoint arrows to the selected edge instead of the cell center", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var graphic = puzzle.painter;
		var cell = puzzle.board.getc(1, 1);
		var px = 100;
		var py = 80;
		var ll = 12;
		var layout = graphic.getCellEndpointArrowLayout(px, py, cell.RT, ll);

		assert(layout.sx < px);
		assert(layout.ex > px);
		assert.equal(layout.sy, py);
		assert.equal(layout.ey, py);
		assert(layout.ex - px > px - layout.sx);
	});

	it("draws a visible shaft and tip for bar endpoint arrows", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var graphic = puzzle.painter;
		var cell = puzzle.board.getc(1, 1);
		var calls = [];
		var g = {
			vid: "",
			fillRectCenter: function() {
				calls.push("shaft");
			},
			beginPath: function() {
				calls.push("begin");
			},
			setOffsetLinePath: function() {
				calls.push("tip-path");
			},
			fill: function() {
				calls.push("fill");
			},
			vhide: function() {
				calls.push("hide");
			}
		};

		graphic.drawCellEndpointArrow(g, "in", 100, 80, cell.RT, 12, 1);

		assert.deepEqual(calls, ["shaft", "begin", "tip-path", "fill"]);
	});

	it("places bar endpoint labels opposite the arrow direction so edge cells stay readable", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var graphic = puzzle.painter;
		var cell = puzzle.board.getc(1, 1);
		var px = 100;
		var py = 80;

		var rightLabel = graphic.getCellEndpointLabelPosition(px, py, cell.RT);
		assert(rightLabel.x < px);
		assert.equal(rightLabel.y, py);

		var upLabel = graphic.getCellEndpointLabelPosition(px, py, cell.UP);
		assert.equal(upLabel.x, px);
		assert(upLabel.y > py);
	});

	it("draws out arrows pointing inward from the chosen bar edge", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var graphic = puzzle.painter;
		var cell = puzzle.board.getc(1, 1);
		var px = 100;
		var py = 80;
		var ll = 12;
		var leftEdge = px - graphic.cw * 0.5;

		var inDir = graphic.getCellEndpointArrowDir("in", cell.RT);
		var outDir = graphic.getCellEndpointArrowDir("out", cell.RT);
		var inLayout = graphic.getCellEndpointArrowLayout(px, py, cell.RT, ll, "in");
		var outLayout = graphic.getCellEndpointArrowLayout(px, py, cell.RT, ll, "out");

		assert.equal(inDir, cell.RT);
		assert.equal(outDir, cell.RT);
		assert(inLayout.ex > px);
		assert(outLayout.sx < leftEdge);
		assert.equal(outLayout.ex, leftEdge);
	});

	it("draws solver overlay lines without mutating answer lines", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var border = puzzle.board.getb(2, 1);
		var calls = [];
		var graphic = puzzle.painter;
		var g = {
			vid: "",
			fillStyle: null,
			fillRectCenter: function() {
				calls.push("line");
			},
			vhide: function() {
				calls.push("hide:" + this.vid);
			}
		};

		border._travellineSolverState = "line";
		assert.equal(border.isLine(), false);

		graphic.range = { borders: [border] };
		graphic.context = g;
		graphic.vinc = function() {
			return g;
		};
		graphic.drawSolverOverlayLines();

		assert.deepEqual(calls, ["line"]);
		assert.equal(border.isLine(), false);
	});

	it("colors paths through the IN and OUT borders", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/5/4");
		var board = puzzle.board;
		puzzle.setMode("play");
		puzzle.setConfig("irowake", true);
		puzzle.mouse.inputPath("left", 1, -1, 1, 3, 5, 3, 5, -1);

		var path = board.getb(2, 3).path;
		assert.strictEqual(board.arrowin.getb().path, path);
		assert.strictEqual(board.arrowout.getb().path, path);
		assert.equal(puzzle.painter.getLineColor(board.arrowin.getb()), path.color);
		assert.equal(puzzle.painter.getLineColor(board.arrowout.getb()), path.color);
		puzzle.toBuffer("svg", 0, 36);
	});

	it("repaints both ends of a line when joining, splitting and recoloring paths", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/8/3");
		var graphic = puzzle.painter;
		var canvas = pzpr.Candle.document.createElement("div");
		pzpr.Candle.start(canvas, "svg");
		graphic.context = canvas.getContext("2d");
		graphic.resizeCanvasByCellSize(36);
		graphic.unsuspend();
		puzzle.setMode("play");
		puzzle.setConfig("irowake", true);

		var left = puzzle.board.getb(2, 3);
		var right = puzzle.board.getb(14, 3);
		function fill(border) {
			return graphic.context.elements["b_line_" + border.id].getAttribute("fill");
		}
		function checkColors() {
			assert.equal(fill(left), left.path.color);
			assert.equal(fill(right), right.path.color);
		}

		puzzle.mouse.inputPath("left", 1, 3, 5, 3);
		puzzle.mouse.inputPath("left", 9, 3, 15, 3);
		checkColors();
		puzzle.mouse.inputPath("left", 5, 3, 9, 3);
		assert.strictEqual(left.path, right.path);
		checkColors();
		puzzle.mouse.inputPath("left", 7, 3, 9, 3);
		assert.notStrictEqual(left.path, right.path);
		checkColors();
		puzzle.irowake();
		checkColors();
		puzzle.setConfig("irowake", false);
		assert.equal(fill(left), graphic.linecolor);
		assert.equal(fill(right), graphic.linecolor);
	});

	["travel-ice", "travel-cwfloor"].forEach(function(mode) {
		it("keeps crossing paths separate while drawing on " + mode, function() {
			var puzzle = new pzpr.Puzzle().open("travelline/3/3");
			puzzle.setMode("edit");
			puzzle.mouse.setInputMode(mode);
			puzzle.mouse.inputPath("left", 3, 3);
			puzzle.setMode("play");
			puzzle.mouse.inputPath("left", 1, 3, 5, 3);
			puzzle.mouse.inputPath("left", 3, 1, 3, 3);
			puzzle.setConfig("irowake", true);

			var edges = puzzle.board.getc(3, 3).adjborder;
			edges.left.path.color = "blue";
			edges.top.path.color = "orange";
			assert.equal(puzzle.painter.getLineColor(edges.right), "blue");
			assert.equal(puzzle.painter.getLineColor(edges.top), "orange");
			puzzle.mouse.inputPath("left", 3, 3, 3, 5);
			assert.equal(puzzle.painter.getLineColor(edges.bottom), "orange");
		});
	});

	it("keeps required lines purple and immutable when coloring paths", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var border = puzzle.board.getb(2, 1);

		puzzle.mouse.setInputMode("travel-required");
		puzzle.mouse.inputPath("left", 1, 1, 3, 1);

		assert.equal(border.ques, 2);
		assert.equal(border.isLine(), true);
		assert.equal(border.line, 0);
		assert.equal(puzzle.painter.getLineColor(border), "#7b3ff2");

		puzzle.setMode("play");
		puzzle.setConfig("irowake", true);
		assert.equal(puzzle.painter.getLineColor(border), "#7b3ff2");
		border.removeLine();
		border.setPeke();

		assert.equal(border.isLine(), true);
		assert.equal(border.qsub, 0);
	});

	it("blocks player line input on border clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var border = puzzle.board.getb(2, 1);

		puzzle.mouse.setInputMode("border");
		puzzle.mouse.inputPath("left", 2, 0, 2, 2);
		assert.equal(border.ques, 3);

		puzzle.setMode("play");
		puzzle.mouse.setInputMode("line");
		puzzle.mouse.inputPath("left", 1, 1, 3, 1);

		assert.equal(border.isLine(), false);
		assert.equal(border.line, 0);
	});

	it("uses line-style dragging for required lines but border-style dragging for border clues", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		puzzle.setMode("edit");
		var border = puzzle.board.getb(2, 1);

		puzzle.mouse.setInputMode("border");
		puzzle.mouse.inputPath("left", 2, 0, 2, 2);
		assert.equal(border.ques, 3);

		puzzle.mouse.setInputMode("country");
		puzzle.mouse.inputPath("left", 2, 0, 2, 2);
		assert.equal(border.ques, 1);

		puzzle.mouse.setInputMode("travel-required");
		puzzle.mouse.inputPath("left", 2, 0, 2, 2);
		assert.equal(border.ques, 1);

		puzzle.mouse.setInputMode("travel-required");
		puzzle.mouse.inputPath("left", 1, 1, 3, 1);
		assert.equal(border.ques, 2);
	});

	it("draws solver not-passed cell crosses without mutating manual auxiliary marks", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var cell = puzzle.board.getc(1, 1);
		var calls = [];
		var graphic = puzzle.painter;
		var g = {
			vid: "",
			strokeStyle: null,
			lineWidth: 0,
			strokeCross: function() {
				calls.push("cross");
			},
			vhide: function() {
				calls.push("hide:" + this.vid);
			}
		};

		cell._travellineSolverCellState = "cross";
		assert.equal(cell.qsub, 0);

		graphic.range = { cells: [cell] };
		graphic.context = g;
		graphic.vinc = function() {
			return g;
		};
		graphic.drawSolverOverlayCellCrosses();

		assert.deepEqual(calls, ["cross"]);
		assert.equal(cell.qsub, 0);
	});

	it("draws a white circle behind slither numbers and hides both when changed or cleared", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var graphic = puzzle.painter;
		var cross = puzzle.board.getx(0, 0);
		var background = "x_slither_bg_" + cross.id;
		var number = "x_slither_" + cross.id;
		var divide = "x_divide_" + cross.id;
		var calls = [];
		var g = {
			vid: "",
			fillStyle: null,
			strokeStyle: null,
			shapeCircle: function() {
				calls.push(["circle", this.vid, this.fillStyle, this.strokeStyle]);
			},
			vhide: function() {
				calls.push(["hide", this.vid]);
			}
		};

		graphic.range = { crosses: [cross] };
		graphic.context = g;
		graphic.vinc = function() {
			return g;
		};
		graphic.disptext = function(text) {
			calls.push([text, g.vid]);
		};

		cross.setQnum(0);
		graphic.drawCrossClues();
		assert.deepEqual(calls, [
			["circle", background, "white", "black"],
			["0", number],
			["hide", divide]
		]);

		calls = [];
		cross.setQnum(12);
		graphic.drawCrossClues();
		assert.deepEqual(calls, [
			["hide", background],
			["hide", number],
			["circle", divide, "#3f8c4f", "black"]
		]);

		calls = [];
		cross.setQnum(-1);
		graphic.drawCrossClues();
		assert.deepEqual(calls, [
			["hide", background],
			["hide", number],
			["hide", divide]
		]);
	});

	it("hides stale point markers when a cell clue changes from dot to pearl", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var graphic = puzzle.painter;
		var cell = puzzle.board.getc(1, 1);
		var calls = [];
		var g = {
			vid: "",
			fillStyle: null,
			strokeStyle: null,
			shapeCircle: function() {
				calls.push(["circle", this.vid]);
			},
			vhide: function() {
				calls.push(["hide", this.vid]);
			}
		};

		cell.setQnum(3);
		graphic.range = { cells: [cell] };
		graphic.context = g;
		graphic.vinc = function() {
			return g;
		};
		graphic.disptext = function() {};

		graphic.drawCellClues();

		assert(calls.some(function(entry) {
			return entry[0] === "circle" && entry[1] === "c_pearl_" + cell.id;
		}));
		assert(calls.some(function(entry) {
			return entry[0] === "hide" && entry[1] === "c_dot_" + cell.id;
		}));
	});

	it("mixes bar transparency with other floor clue colors", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/3");
		var cell = puzzle.board.getc(1, 1);
		var graphic = puzzle.painter;

		cell.setQues(32 | 8);
		var color = graphic.getBGCellColor(cell);

		assert.notEqual(color, "rgba(160,160,160,0.55)");
		assert(/^rgba?\(/.test(color));
	});

	it("maps edge border placement onto bar endpoints with the same drag direction", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;
		var topBar = board.getc(1, 1);
		var topBorder = board.getb(1, 0);
		var topBar2 = board.getc(3, 1);
		var topBorder2 = board.getb(3, 0);

		topBar.setFloorFlag(32);
		topBar2.setFloorFlag(32);

		puzzle.mouse.setEndpointByBorder(topBorder, 1, topBar.DN);
		assert.equal(board.arrowin.oncell(), true);
		assert.equal(board.arrowin.getc(), topBar);
		assert.equal(board.arrowin.getdir(), topBar.DN);

		puzzle.mouse.setEndpointByBorder(topBorder2, 2, topBar2.UP);
		assert.equal(board.arrowout.oncell(), true);
		assert.equal(board.arrowout.getc(), topBar2);
		assert.equal(board.arrowout.getdir(), topBar2.UP);
	});

	it("treats visible outer cells as edge cells for bar endpoint dragging", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/3");
		var board = puzzle.board;

		assert.equal(board.getc(1, 1).isOnBoardEdge(), true);
		assert.equal(board.getc(3, 3).isOnBoardEdge(), false);
	});

	it("places in and out on an edge bar according to drag direction", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("arrow");
		var board = puzzle.board;
		var topBar = board.getc(1, 1);
		var topBar2 = board.getc(3, 1);

		topBar.setFloorFlag(32);
		topBar2.setFloorFlag(32);

		puzzle.mouse.inputPath("left", 1, 0, 1, 1);
		assert.equal(board.arrowin.oncell(), true);
		assert.equal(board.arrowin.getc(), topBar);
		assert.equal(board.arrowin.getdir(), topBar.DN);

		puzzle.mouse.inputPath("left", 3, 1, 3, 0);
		assert.equal(board.arrowout.oncell(), true);
		assert.equal(board.arrowout.getc(), topBar2);
		assert.equal(board.arrowout.getdir(), topBar2.UP);
	});

	it("keeps stable text ids for bar endpoint labels and hides stale bar arrows", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;
		var graphic = puzzle.painter;
		var inBar = board.getc(3, 1);
		var outBorder = board.getb(5, 0);
		var calls = [];
		var g = {
			vid: "",
			fillStyle: null,
			fillRectCenter: function() {},
			beginPath: function() {},
			setOffsetLinePath: function() {},
			fill: function() {},
			vhide: function() {
				calls.push(["hide", this.vid]);
			}
		};

		inBar.setFloorFlag(32);
		board.arrowin.set(inBar, inBar.DN);
		board.arrowout.set(outBorder);

		graphic.context = g;
		graphic.vinc = function() {
			return g;
		};
		graphic.disptext = function(text) {
			calls.push([text, g.vid]);
		};

		graphic.drawInOut();

		assert(calls.some(function(entry) {
			return entry[0] === "IN" && entry[1] === "string_in";
		}));
		assert(calls.some(function(entry) {
			return entry[0] === "OUT" && entry[1] === "string_out";
		}));
		assert(calls.some(function(entry) {
			return entry[0] === "hide" && entry[1] === "out_cell_arrow_shaft";
		}));
		assert(calls.some(function(entry) {
			return entry[0] === "hide" && entry[1] === "out_cell_arrow_tip";
		}));
	});

	it("does not freeze the inout layer so bar arrow paths can rotate", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var graphic = puzzle.painter;
		var options;

		graphic.context = { vid: "", vhide: function() {} };
		graphic.vinc = function(layerid, rendering, freeze) {
			options = { layerid: layerid, rendering: rendering, freeze: freeze };
			return this.context;
		};
		graphic.disptext = function() {};

		graphic.drawInOut();

		assert.deepEqual(options, {
			layerid: "inout",
			rendering: "auto",
			freeze: undefined
		});
	});

	it("treats country and blocked borders as divide separators", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/2/2");
		var board = puzzle.board;
		var checker = puzzle.checker;
		var center = board.getx(2, 2);

		board.getx(0, 0).setQnum(12);
		center.setQnum(11);
		center.relbd(-1, 0).setLine();
		center.relbd(0, -1).setQues(1);
		center.relbd(0, 1).setQues(1);
		center.relbd(1, 0).setQues(3);

		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkDivideRegions();

		assert.equal(checker.failcode.length, 0);
	});

	it("checks clockwise floors against the in and out arrow direction at endpoints", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		var board = puzzle.board;
		var cells = [0, 1, 2, 3, 4, 5, 6, 7].map(function(id) {
			return board.cell[id];
		});
		var path = [4, 0, 1, 2, 3, 7];
		var checker = puzzle.checker;

		function borderBetween(a, b) {
			return board.getb((a.bx + b.bx) >> 1, (a.by + b.by) >> 1);
		}

		cells.forEach(function(cell) {
			cell.setFloorFlag(16);
		});
		board.arrowin.set(board.getb(0, 3));
		board.arrowout.set(board.getb(8, 3));
		board.arrowin.getb().setLine();
		board.arrowout.getb().setLine();
		for (var i = 1; i < path.length; i++) {
			borderBetween(board.cell[path[i - 1]], board.cell[path[i]]).setLine();
		}

		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkClockwiseFloors();
		assert.equal(checker.failcode[0], "tlCwFloor");
	});

	it("swaps in and out when dragging the opposite direction on the same edge bar", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/4/2");
		puzzle.setMode("edit");
		puzzle.mouse.setInputMode("arrow");
		var board = puzzle.board;
		var topBar = board.getc(3, 1);
		var oldOut = board.arrowout.getb();

		topBar.setFloorFlag(32);

		puzzle.mouse.inputPath("left", 3, 0, 3, 1);
		assert.equal(board.arrowin.oncell(), true);
		assert.equal(board.arrowin.getc(), topBar);
		assert.equal(board.arrowin.getdir(), topBar.DN);

		puzzle.mouse.inputPath("left", 3, 1, 3, 0);
		assert.equal(board.arrowout.oncell(), true);
		assert.equal(board.arrowout.getc(), topBar);
		assert.equal(board.arrowout.getdir(), topBar.UP);
		assert.equal(board.arrowin.oncell(), false);
		assert.equal(board.arrowin.getb(), oldOut);
		assert.equal(oldOut.qdir, oldOut.DN);
	});

	it("clears floor clues while dragging clear input", function() {
		var puzzle = new pzpr.Puzzle().open("travelline/3/1");
		puzzle.setMode("edit");

		puzzle.mouse.setInputMode("travel-ice");
		puzzle.mouse.inputPath("left", 1, 1, 3, 1, 5, 1);
		assert.deepEqual(
			Array.prototype.map.call(puzzle.board.cell, function(cell) {
				return cell.ques;
			}),
			[1, 1, 1]
		);

		puzzle.mouse.setInputMode("clear");
		puzzle.mouse.inputPath("left", 1, 1, 3, 1, 5, 1);
		assert.deepEqual(
			Array.prototype.map.call(puzzle.board.cell, function(cell) {
				return cell.ques;
			}),
			[0, 0, 0]
		);
	});

	it("checks ice at an entrance against the outside direction", function() {
		var straight = new pzpr.Puzzle().open("travelline/2/1");
		var board = straight.board;
		board.arrowin.input(board.getb(0, 1));
		board.arrowout.input(board.getb(4, 1));
		board.getc(1, 1).setFloorFlag(1);
		[board.getb(0, 1), board.getb(2, 1), board.getb(4, 1)].forEach(function(
			border
		) {
			border.setLine();
		});
		assert.equal(straight.check(true).complete, true);

		var turn = new pzpr.Puzzle().open("travelline/2/2");
		board = turn.board;
		board.arrowin.input(board.getb(1, 0));
		board.arrowout.input(board.getb(4, 3));
		board.getc(1, 1).setFloorFlag(1);
		[
			board.getb(1, 0),
			board.getb(2, 1),
			board.getb(3, 2),
			board.getb(4, 3)
		].forEach(function(border) {
			border.setLine();
		});
		assert.equal(turn.check(true)[0], "tlIceTurn");
	});

	it("checks both passes of an ice white pearl at a crossing", function() {
		var url =
			"travelline/5/4/0000000r3g4k/-/-/-/b.f.1+c.f.1+d.f.1/0/2";
		var valid = new pzpr.Puzzle().open(url);
		var validBoard = valid.board;
		[
			[5, 4],
			[5, 6],
			[4, 5],
			[6, 5],
			[6, 3],
			[7, 4]
		].forEach(function(pos) {
			validBoard.getb(pos[0], pos[1]).setLine();
		});
		var checker = valid.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkWhitePearl();
		assert.equal(checker.failcode.length, 0);

		var invalid = new pzpr.Puzzle().open(url);
		var invalidBoard = invalid.board;
		[
			[5, 4],
			[5, 6],
			[4, 5],
			[6, 5],
			[6, 3]
		].forEach(function(pos) {
			invalidBoard.getb(pos[0], pos[1]).setLine();
		});
		checker = invalid.checker;
		checker.failcode = [];
		checker.failcode.add = function(code) {
			this.push(code);
		};
		checker.checkOnly = true;
		checker.checkWhitePearl();
		assert.equal(checker.failcode[0], "tlWhitePearl");
	});
});
