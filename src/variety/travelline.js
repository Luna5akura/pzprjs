//
// Travel Line / travelline.js
//
var TL_FLOOR_FLAGS = {
	ICE: 1,
	NOTOUCH: 2,
	NOADJ: 4,
	SLOOP: 8,
	CWFLOOR: 16,
	BAR: 32
};
var TL_BORDER_CLUES = {
	COUNTRY: 1,
	REQUIRED: 2,
	BLOCK: 3,
	BOUNDARY_ARROW: 4
};

// Format Z packs six bits per URL-safe character. Legacy bodies always start
// with a base-32 border digit (or a number16 cell token on a 1x1 board).
// In board ID order, write floors, inside borders, arrows, crosses and cell
// types. Cell directions and numbers follow, then IN/OUT and 0-5 padding bits.
var TL_URL = (function() {
	var alphabet =
		"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
	// The last tag stores an explicit clue number, including legacy -2.
	var cellTypes = [3, 4, 7, 8, 14, 15, 16, -2];
	var crossTypes = [0, 1, 2, 3, 4, 11, 12, 13];

	function bits(value, width) {
		if (value < 0 || value >= Math.pow(2, width)) {
			throw new Error("Travel Line value does not fit its field");
		}
		return width ? value.toString(2).padStart(width, "0") : "";
	}

	function widthFor(size) {
		return size > 1 ? (size - 1).toString(2).length : 0;
	}

	// Elias gamma for positive integers, including run lengths.
	function gamma(value) {
		var binary = value.toString(2);
		return binary.padStart(2 * binary.length - 1, "0");
	}

	// A layer is empty (0), a bitmap (10), alternating runs (110), or a
	// sparse list (111). Rice-code the gaps using the mean spacing to set
	// the remainder width, so the decoder only needs the number of marks.
	function mask(raw) {
		var first = raw.indexOf("1");
		if (first < 0) {
			return "0";
		}
		var best = "10" + raw;
		var runs = "110" + raw.charAt(0);
		var count = 0;
		var start = 0;
		for (var i = 0; i < raw.length; i++) {
			if (raw.charAt(i) === "1") {
				count++;
			}
			if (raw.charAt(i) !== raw.charAt(i + 1)) {
				runs += gamma(i + 1 - start);
				start = i + 1;
			}
		}
		if (runs.length < best.length) {
			best = runs;
		}
		var width = widthFor(Math.ceil(raw.length / count)) - 1;
		if (width < 1 || count * (width + 1) >= best.length) {
			return best;
		}
		var step = Math.pow(2, width);
		var sparse = "111" + gamma(count);
		var prev = -1;
		for (var pos = first; pos >= 0; pos = raw.indexOf("1", pos + 1)) {
			var gap = pos - prev - 1;
			sparse +=
				"0".repeat(Math.floor(gap / step)) + "1" + bits(gap % step, width);
			prev = pos;
		}
		return sparse.length < best.length ? sparse : best;
	}

	function Reader(data) {
		this.pos = 0;
		this.data = data.replace(/[\s\S]/g, function(c) {
			var value = alphabet.indexOf(c);
			if (value < 0) {
				throw new Error("Invalid Travel Line URL character");
			}
			return bits(value, 6);
		});
	}
	Reader.prototype.take = function(width) {
		var start = this.pos;
		this.pos += width;
		if (this.pos > this.data.length) {
			throw new Error("Truncated Travel Line URL");
		}
		return this.data.slice(start, this.pos);
	};
	Reader.prototype.read = function(width) {
		return width ? parseInt(this.take(width), 2) : 0;
	};
	Reader.prototype.gamma = function() {
		var width = 0;
		while (!this.read(1)) {
			if (++width > 52) {
				throw new Error("Invalid Travel Line number");
			}
		}
		return Math.pow(2, width) + this.read(width);
	};
	Reader.prototype.mask = function(size) {
		if (!this.read(1)) {
			return "";
		}
		if (!this.read(1)) {
			return this.take(size);
		}
		var raw = "";
		if (!this.read(1)) {
			var bit = this.read(1);
			while (raw.length < size) {
				var length = this.gamma();
				if (length > size - raw.length) {
					throw new Error("Invalid Travel Line run");
				}
				raw += String(bit).repeat(length);
				bit ^= 1;
			}
		} else {
			var count = this.gamma();
			var width = widthFor(Math.ceil(size / count)) - 1;
			if (width < 1) {
				throw new Error("Invalid Travel Line count");
			}
			var step = Math.pow(2, width);
			for (var i = 0; i < count; i++) {
				var gap = 0;
				while (!this.read(1)) {
					gap += step;
				}
				gap += this.read(width);
				if (gap >= size - raw.length) {
					throw new Error("Invalid Travel Line position");
				}
				raw += "0".repeat(gap) + "1";
			}
		}
		return raw;
	};

	// Store positions separately from values. A repeated type costs only
	// one tag for the whole layer, even if it covers the entire board.
	function layer(pieces, width, get) {
		var raw = "",
			values = "",
			same = true,
			first = null;
		for (var i = 0; i < pieces.length; i++) {
			var value = get(pieces[i]);
			raw += value < 0 ? "0" : "1";
			if (value >= 0 && width) {
				if (first === null) {
					first = value;
				}
				same = same && value === first;
				values += bits(value, width);
			}
		}
		if (values.length > width) {
			values = same ? "1" + bits(first, width) : "0" + values;
		}
		return mask(raw) + values;
	}

	Reader.prototype.layer = function(pieces, width, set) {
		var raw = this.mask(pieces.length);
		var first = raw.indexOf("1");
		var same = width && first !== raw.lastIndexOf("1") && this.read(1);
		var value = same ? this.read(width) : 0;
		for (var i = first; i >= 0; i = raw.indexOf("1", i + 1)) {
			set(pieces[i], same ? value : this.read(width));
		}
	};

	// Long sequences of Order clues often progress by a constant step.
	// Try row and column order, storing only exceptions to that prediction.
	function byColumn(a, b) {
		return a.bx - b.bx || a.by - b.by;
	}

	function encodeNumbers(cells) {
		if (!cells.length) {
			return "";
		}
		var max = 0;
		for (var i = 0; i < cells.length; i++) {
			max = Math.max(max, cells[i].qnum2);
		}
		var width = widthFor(max + 1);
		var header = gamma(width + 1);
		var literal = "";
		function predict(ordered) {
			var prev = -1,
				step = 1;
			var exceptions = "",
				values = "";
			for (var k = 0; k < ordered.length; k++) {
				var n = Math.max(0, ordered[k].qnum2);
				var miss = n !== prev + step;
				exceptions += miss ? "1" : "0";
				if (miss) {
					values += bits(n, width);
				}
				step = n - prev;
				prev = n;
			}
			return mask(exceptions) + values;
		}
		for (var j = 0; j < cells.length; j++) {
			literal += bits(Math.max(0, cells[j].qnum2), width);
		}
		if (cells.length < 3 || !width) {
			return header + literal;
		}
		var rows = "10" + predict(cells);
		var cols = "11" + predict(cells.slice().sort(byColumn));
		var best = rows.length <= cols.length ? rows : cols;
		return header + (best.length <= literal.length ? best : "0" + literal);
	}

	Reader.prototype.numbers = function(cells) {
		if (!cells.length) {
			return;
		}
		var width = this.gamma() - 1;
		if (width > 53) {
			throw new Error("Invalid Travel Line number width");
		}
		var predict = cells.length >= 3 && width && this.read(1);
		if (predict && this.read(1)) {
			cells.sort(byColumn);
		}
		var exceptions = predict ? this.mask(cells.length) : "";
		var prev = -1,
			step = 1;
		for (var i = 0; i < cells.length; i++) {
			var n =
				predict && exceptions.charAt(i) !== "1"
					? prev + step
					: this.read(width);
			if (n < 0 || n >= Math.pow(2, width)) {
				throw new Error("Invalid Travel Line sequence");
			}
			cells[i].qnum2 = n;
			step = n - prev;
			prev = n;
		}
	};

	// Stacked flags can share positions. Separate bitmaps usually win for
	// large single-color areas or independently scattered floors.
	function encodeFloors(cells) {
		var combined = layer(cells, 6, function(cell) {
			return cell.ques || -1;
		});
		if (combined === "0") {
			return "0";
		}
		var separate = "";
		for (var flag = 1; flag <= TL_FLOOR_FLAGS.BAR; flag *= 2) {
			separate += layer(cells, 0, function(cell) {
				return cell.ques & flag ? 0 : -1;
			});
		}
		return separate.length < combined.length
			? "10" + separate
			: "11" + combined;
	}

	function encode(bd) {
		var outer = 2 * (bd.cols + bd.rows);
		var offset = bd.border.length - outer;
		var str = encodeFloors(bd.cell);
		// A single required or blocked edge must not add type bits to
		// every country border. The three masks only cover interior edges.
		var inside = Array.prototype.slice.call(bd.border, 0, offset);
		var borders = "";
		for (var type = 1; type <= TL_BORDER_CLUES.BLOCK; type++) {
			borders += layer(inside, 0, function(border) {
				return border.ques === type ? 0 : -1;
			});
		}
		str += borders === "000" ? "0" : "1" + borders;
		str += layer(bd.border, 2, function(border) {
			return border.isTravelLineBoundaryArrow() ? border.qnum - 1 : -1;
		});
		str += layer(bd.cross, 3, function(cross) {
			return crossTypes.indexOf(cross.qnum);
		});
		var numbered = [],
			extra = "";
		str += layer(bd.cell, 3, function(cell) {
			if (cell.qnum === -1) {
				return -1;
			}
			if (cell.isYajilin() || cell.isCw()) {
				extra += bits(cell.qdir, 3);
			}
			if (cell.isYajilin() || cell.isCw() || cell.isOrder()) {
				numbered.push(cell);
			}
			var tag = cellTypes.indexOf(cell.qnum);
			if (tag < 0 || cell.qnum === -2) {
				extra += gamma(cell.qnum + 3);
				return 7;
			}
			return tag;
		});
		str += extra + encodeNumbers(numbered);

		function endpoint(address) {
			if (address.oncell()) {
				return (
					"1" +
					bits(address.getc().id, widthFor(bd.cell.length)) +
					bits(address.getdir(), 3)
				);
			}
			return "0" + bits(address.getid() - offset, widthFor(outer));
		}
		if (
			bd.arrowin.getid() === offset &&
			bd.arrowout.getid() === offset + (bd.cols >= 3 ? 2 : bd.cols)
		) {
			str += "0";
		} else {
			str += "1" + endpoint(bd.arrowin) + endpoint(bd.arrowout);
		}
		return (
			"Z" +
			str.replace(/.{1,6}/g, function(chunk) {
				return alphabet.charAt(parseInt(chunk.padEnd(6, "0"), 2));
			})
		);
	}

	function decode(bd, data) {
		var outer = 2 * (bd.cols + bd.rows);
		var offset = bd.border.length - outer;
		var reader = new Reader(data);
		if (reader.read(1)) {
			if (reader.read(1)) {
				reader.layer(bd.cell, 6, function(cell, value) {
					cell.ques = value;
				});
			} else {
				for (var flag = 1; flag <= TL_FLOOR_FLAGS.BAR; flag *= 2) {
					reader.layer(bd.cell, 0, function(cell) {
						cell.ques |= flag;
					});
				}
			}
		}
		if (reader.read(1)) {
			var inside = Array.prototype.slice.call(bd.border, 0, offset);
			for (var type = 1; type <= TL_BORDER_CLUES.BLOCK; type++) {
				reader.layer(inside, 0, function(border) {
					if (border.ques) {
						throw new Error("Conflicting Travel Line borders");
					}
					border.ques = type;
				});
			}
		}
		reader.layer(bd.border, 2, function(border, value) {
			border.qnum = value + 1;
		});
		reader.layer(bd.cross, 3, function(cross, value) {
			cross.qnum = crossTypes[value];
		});
		var marked = [],
			numbered = [];
		reader.layer(bd.cell, 3, function(cell, value) {
			cell.qnum = cellTypes[value];
			marked.push(cell);
		});
		for (var i = 0; i < marked.length; i++) {
			var cell = marked[i];
			if (cell.isYajilin() || cell.isCw()) {
				cell.qdir = reader.read(3);
				if (cell.qdir > cell.RT) {
					throw new Error("Invalid Travel Line direction");
				}
			}
			if (cell.isYajilin() || cell.isCw() || cell.isOrder()) {
				numbered.push(cell);
			} else if (cell.qnum === -2) {
				cell.qnum = reader.gamma() - 3;
			}
		}
		reader.numbers(numbered);

		function endpoint(address) {
			var oncell = reader.read(1);
			var id = reader.read(widthFor(oncell ? bd.cell.length : outer));
			var dir = oncell ? reader.read(3) : 0;
			if (id >= (oncell ? bd.cell.length : outer) || dir > 4) {
				throw new Error("Invalid Travel Line endpoint");
			}
			address.set(oncell ? bd.cell[id] : bd.border[offset + id], dir);
		}
		if (reader.read(1)) {
			endpoint(bd.arrowin);
			endpoint(bd.arrowout);
		} else {
			bd.arrowin.setarrow(bd.arrowin.getb());
			bd.arrowout.setarrow(bd.arrowout.getb());
		}
		if (!/^0{0,5}$/.test(reader.data.slice(reader.pos))) {
			throw new Error("Invalid Travel Line URL padding");
		}
	}

	return { encode: encode, decode: decode };
})();

(function(pidlist, classbase) {
	if (typeof module === "object" && module.exports) {
		module.exports = [pidlist, classbase];
	} else {
		pzpr.classmgr.makeCustom(pidlist, classbase);
	}
})(["travelline"], {
	MouseEvent: {
		draggingSG: false,
		directedCluePlacedOnStart: false,
		inputModes: {
			edit: [
				"arrow",
				"border",
				"bar",
				"travel-sloop",
				"travel-order",
				"travel-ice",
				"travel-cwfloor",
				"travel-white",
				"travel-black",
				"travel-dotw",
				"travel-dotb",
				"travel-notouch",
				"travel-noadj",
					"travel-slither",
					"travel-div1",
					"travel-div2",
					"travel-div3",
					"travel-yajilin",
					"travel-cw",
					"country",
				"travel-required",
				"travel-boundary-arrow",
				"clear",
				"info-line"
			],
			play: ["line", "peke", "subcross", "diraux", "info-line"]
		},

		mouseinput: function() {
			if (this.puzzle.editmode) {
				if (this.inputMode === "arrow") {
					this.inputarrow_line();
					return;
				}
				if (this.inputMode === "travel-required") {
					this.inputRequiredLine();
					return;
				}
				if (this.inputMode === "travel-boundary-arrow") {
					this.inputBoundaryArrow();
					return;
				}
				if (this.isBorderClueInputMode()) {
					this.inputBorderClue();
					return;
				}
				if (this.inputMode === "travel-order") {
					this.inputOrderClue();
					return;
				}
				if (this.isDirectedInputMode()) {
					this.inputDirectedClue();
					return;
				}
				if (this.isCrossInputMode()) {
					this.inputCrossClue();
					return;
				}
				if (this.inputMode === "clear") {
					this.inputClearClue();
					return;
				}
				if (this.mousestart || this.mousemove) {
					this.inputClue();
				}
				return;
			}
			this.common.mouseinput.call(this);
		},

		mouseinput_other: function() {
			if (this.inputMode === "subcross") {
				this.inputNoPassAux();
			} else if (this.inputMode === "diraux") {
				if (this.mousestart || this.mousemove) {
					this.inputdiraux_mousemove();
				} else if (this.mouseend && this.notInputted()) {
					this.clickdiraux();
				}
			}
		},

		mouseinput_auto: function() {
			if (this.puzzle.playmode) {
				if (this.btn === "left") {
					if (this.mousestart || this.mousemove) {
						this.inputLine();
					} else if (this.mouseend && this.notInputted()) {
						this.clickdiraux();
					}
				} else if (this.btn === "right") {
					if (this.mousestart) {
						this.inputdiraux_mousedown();
					} else if (this.inputData === 2 || this.inputData === 3) {
						this.inputpeke();
					} else if (this.mousemove) {
						this.inputdiraux_mousemove();
					} else if (this.mouseend && this.notInputted()) {
						this.inputNoPassAux();
					}
				}
				return;
			}

			if (this.inputMode === "arrow") {
				this.inputarrow_line();
			} else if (this.inputMode === "travel-required") {
				this.inputRequiredLine();
			} else if (this.inputMode === "travel-boundary-arrow") {
				this.inputBoundaryArrow();
			} else if (this.isBorderClueInputMode()) {
				this.inputBorderClue();
			} else if (this.inputMode === "travel-order") {
				this.inputOrderClue();
			} else if (this.isDirectedInputMode()) {
				this.inputDirectedClue();
			} else if (this.isCrossInputMode()) {
				this.inputCrossClue();
			} else if (this.inputMode === "clear") {
				this.inputClearClue();
			} else if (this.mousestart || this.mousemove) {
				this.inputClue();
			}
		},
		isDirectedInputMode: function() {
			return (
				this.inputMode === "travel-yajilin" ||
				this.inputMode === "travel-cw"
			);
		},
		isBorderClueInputMode: function() {
			return this.inputMode === "border" || this.inputMode === "country";
		},
		isBoundaryArrowInputMode: function() {
			return this.inputMode === "travel-boundary-arrow";
		},
		isCrossInputMode: function() {
			return (
				this.inputMode === "travel-slither" ||
				this.inputMode === "travel-div1" ||
				this.inputMode === "travel-div2" ||
				this.inputMode === "travel-div3"
			);
		},

		inputLine: function() {
			var cell = this.getcell();
			this.initFirstCell(cell);

			var pos = this.getpos(0);
			if (this.prevPos.equals(pos)) {
				return;
			}
			var border = this.prevPos.getnb(pos);
			if (!border.isnull) {
				if (this.inputData === null) {
					this.inputData = border.line > 0 ? 0 : 1;
				}
				if (this.inputData === 1) {
					border.setLine();
				} else if (this.inputData === 0) {
					border.removeLine();
				}
				border.draw();
			}
			this.prevPos = pos;
		},
		inputRequiredLine: function() {
			var cell = this.getcell();
			this.initFirstCell(cell);

			var pos = this.getpos(0);
			if (this.prevPos.equals(pos)) {
				return;
			}
			var border = this.prevPos.getnb(pos);
			if (!border.isnull && border.inside) {
				if (this.inputData === null) {
					this.inputData = border.isRequiredLine() ? 0 : TL_BORDER_CLUES.REQUIRED;
				}
				border.setQues(this.inputData);
				border.draw();
			}
			this.prevPos = pos;
		},
		inputBoundaryArrow: function() {
			if (!this.mousestart && !this.mousemove && !this.mouseend) {
				return;
			}
			var pos = this.getpos(0);
			if (this.mousestart) {
				this.firstPoint = this.inputPoint.clone();
			}
			if (this.prevPos.equals(pos)) {
				if (this.mouseend) {
					this.inputBoundaryArrowAtPointer();
				}
				return;
			}
			if (this.inputData !== null) {
				this.prevPos = pos;
				return;
			}

			var border = this.prevPos.getnb(pos);
			if (!border.isnull) {
				var dir = this.prevPos.getdir(pos, 2);
				if (this.btn === "right") {
					border.setQnum(-1);
					border.draw();
				} else if (this.isBoundaryArrowDirection(border, dir)) {
					border.setQnum(border.qnum === dir ? -1 : dir);
					border.draw();
				}
				this.inputData = 1;
				this.prevPos = pos;
				return;
			}

			border = this.prevPos.getborderobj(pos);
			if (border.isnull) {
				this.prevPos = pos;
				return;
			}

			var dir = this.prevPos.getdir(pos, 1);
			if (dir === border.NDIR) {
				dir = pos.getdir(this.prevPos, 1);
			}
			if (this.btn === "right") {
				if (border.isTravelLineBoundaryArrow()) {
					border.setQnum(-1);
					border.draw();
				}
			} else if (this.isBoundaryArrowDirection(border, dir)) {
				border.setQnum(border.qnum === dir ? -1 : dir);
				border.draw();
			}
			this.inputData = 1;
			this.prevPos = pos;
		},
		inputBoundaryArrowAtPointer: function() {
			var border = this.getborder(0.25);
			if (border.isnull) {
				return;
			}
			if (this.btn === "right") {
				border.setQnum(-1);
			} else if (border.inside) {
				return;
			} else if (border.isTravelLineBoundaryArrow()) {
				border.setQnum(this.getNextBoundaryArrowDirection(border));
			} else {
				border.setQnum(this.getDefaultBoundaryArrowDirection(border));
			}
			border.draw();
			this.mousereset();
		},
		isBoundaryArrowDirection: function(border, dir) {
			if (border.inside) {
				return (
					dir === border.UP ||
					dir === border.DN ||
					dir === border.LT ||
					dir === border.RT
				);
			}
			var bd = this.board;
			return (
				(border.by === bd.minby + 2 &&
					(dir === border.UP || dir === border.DN)) ||
				(border.by === bd.maxby - 2 &&
					(dir === border.UP || dir === border.DN)) ||
				(border.bx === bd.minbx + 2 &&
					(dir === border.LT || dir === border.RT)) ||
				(border.bx === bd.maxbx - 2 &&
					(dir === border.LT || dir === border.RT))
			);
		},
		getDefaultBoundaryArrowDirection: function(border) {
			var bd = this.board;
			if (border.by === bd.minby + 2) {
				return border.DN;
			}
			if (border.by === bd.maxby - 2) {
				return border.UP;
			}
			if (border.bx === bd.minbx + 2) {
				return border.RT;
			}
			if (border.bx === bd.maxbx - 2) {
				return border.LT;
			}
			return border.NDIR;
		},
		getNextBoundaryArrowDirection: function(border) {
			var dir = border.getTravelLineBoundaryArrow();
			if (dir === border.UP) {
				return border.DN;
			}
			if (dir === border.DN) {
				return border.UP;
			}
			if (dir === border.LT) {
				return border.RT;
			}
			if (dir === border.RT) {
				return border.LT;
			}
			return this.getDefaultBoundaryArrowDirection(border);
		},

		inputarrow_line: function() {
			var pos = this.getpos(0);
			if (this.mousestart) {
				this.firstPoint = this.inputPoint.clone();
			}
			if (this.prevPos.equals(pos)) {
				if (!this.mousestart) {
					this.inputarrow_edgecell();
				}
				return;
			}

			var border = this.prevPos.getnb(pos);
			if (border.isnull) {
				border = pos.getb();
			}
			if (border.isnull) {
				border = this.prevPos.getb();
			}
			if (!border.isnull && !this.mousestart) {
				var dir = this.prevPos.getdir(pos, 2);
				if (dir === border.NDIR) {
					dir = this.prevPos.getdir(pos, 1);
				}
				if (border.inside && this.inputData === null) {
					this.inputarrow_internal(pos, dir);
				} else if (!border.inside && this.inputData === null) {
					this.inputarrow_inout(border, dir);
				}
				border.draw();
			}
			this.prevPos = pos;
		},
		inputarrow_internal: function(pos, dir) {
			if (dir === this.board.emptyborder.NDIR) {
				return;
			}
			var cell1 = this.prevPos.getc();
			var cell2 = pos.getc();
			if (cell1.isnull || cell2.isnull) {
				return;
			}
			if (cell1.isBar() && !cell2.isBar()) {
				this.board.arrowin.input(cell1, dir);
				this.inputData = 1;
				this.mousereset();
			} else if (!cell1.isBar() && cell2.isBar()) {
				this.board.arrowout.input(cell2, dir);
				this.inputData = 1;
				this.mousereset();
			}
		},
		inputarrow_edgecell: function() {
			if (this.inputData !== null || !this.firstPoint) {
				return;
			}
			var cell = this.getcell();
			if (cell.isnull || !cell.isOnBoardEdge()) {
				return;
			}
			var dx = this.inputPoint.bx - this.firstPoint.bx;
			var dy = this.inputPoint.by - this.firstPoint.by;
			if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) {
				return;
			}
			var bd = this.board;
			var edgeInfo = this.getEdgeDragInfo(cell, dx, dy);
			if (cell.isBar() && edgeInfo.dir !== bd.emptyborder.NDIR) {
				if (edgeInfo.type === 1) {
					bd.arrowin.input(cell, edgeInfo.dir);
				} else if (edgeInfo.type === 2) {
					bd.arrowout.input(cell, edgeInfo.dir);
				}
				this.mousereset();
				return;
			}
			var border = bd.emptyborder;
			var dir = 0;
			if (cell.by === bd.minby + 1 && Math.abs(dy) >= Math.abs(dx)) {
				border = bd.getb(cell.bx, cell.by - 1);
				dir = dy > 0 ? border.DN : border.UP;
			} else if (cell.by === bd.maxby - 1 && Math.abs(dy) >= Math.abs(dx)) {
				border = bd.getb(cell.bx, cell.by + 1);
				dir = dy > 0 ? border.DN : border.UP;
			} else if (cell.bx === bd.minbx + 1 && Math.abs(dx) >= Math.abs(dy)) {
				border = bd.getb(cell.bx - 1, cell.by);
				dir = dx > 0 ? border.RT : border.LT;
			} else if (cell.bx === bd.maxbx - 1 && Math.abs(dx) >= Math.abs(dy)) {
				border = bd.getb(cell.bx + 1, cell.by);
				dir = dx > 0 ? border.RT : border.LT;
			}
			if (!border.isnull && !border.inside && dir !== border.NDIR) {
				this.inputarrow_inout(border, dir);
			}
		},
		getEdgeDragInfo: function(cell, dx, dy) {
			var bd = this.board;
			var dir = bd.emptyborder.NDIR;
			var type = 0;
			if (cell.adjacent.top.group !== "cell" && Math.abs(dy) >= Math.abs(dx)) {
				dir = dy > 0 ? cell.DN : cell.UP;
				type = dy > 0 ? 1 : 2;
			} else if (
				cell.adjacent.bottom.group !== "cell" &&
				Math.abs(dy) >= Math.abs(dx)
			) {
				dir = dy > 0 ? cell.DN : cell.UP;
				type = dy < 0 ? 1 : 2;
			} else if (
				cell.adjacent.left.group !== "cell" &&
				Math.abs(dx) >= Math.abs(dy)
			) {
				dir = dx > 0 ? cell.RT : cell.LT;
				type = dx > 0 ? 1 : 2;
			} else if (
				cell.adjacent.right.group !== "cell" &&
				Math.abs(dx) >= Math.abs(dy)
			) {
				dir = dx > 0 ? cell.RT : cell.LT;
				type = dx < 0 ? 1 : 2;
			}
			return {
				dir: dir,
				type: type
			};
		},
		inputarrow_inout: function(border, dir) {
			var val = this.checkinout(border, dir);
			if (val > 0) {
				this.setEndpointByBorder(border, val, dir);
				this.mousereset();
			}
		},
		checkinout: function(border, dir) {
			if (border.isnull) {
				return 0;
			}
			var bd = this.board;
			var bx = border.bx;
			var by = border.by;
			if (
				(bx === bd.minbx + 2 && dir === border.RT) ||
				(bx === bd.maxbx - 2 && dir === border.LT) ||
				(by === bd.minby + 2 && dir === border.DN) ||
				(by === bd.maxby - 2 && dir === border.UP)
			) {
				return 1;
			} else if (
				(bx === bd.minbx + 2 && dir === border.LT) ||
				(bx === bd.maxbx - 2 && dir === border.RT) ||
				(by === bd.minby + 2 && dir === border.UP) ||
				(by === bd.maxby - 2 && dir === border.DN)
			) {
				return 2;
			}
			return 0;
		},
		setEndpointByBorder: function(border, type, dir) {
			var entryCell = this.board.getEntryCellByBorder(border);
			if (!entryCell.isnull && entryCell.isBar()) {
				if (type === 1) {
					this.board.arrowin.input(entryCell, dir);
				} else if (type === 2) {
					this.board.arrowout.input(entryCell, dir);
				}
				return;
			}
			if (type === 1) {
				this.board.arrowin.input(border);
			} else if (type === 2) {
				this.board.arrowout.input(border);
			}
		},

		inputClue: function() {
			var cell = this.getcell();
			if (cell.isnull || cell === this.mouseCell) {
				return;
			}
			if (cell !== this.cursor.getc()) {
				this.setcursor(cell);
			}
			var floorFlag = {
				bar: TL_FLOOR_FLAGS.BAR,
				"travel-sloop": TL_FLOOR_FLAGS.SLOOP,
				"travel-ice": TL_FLOOR_FLAGS.ICE,
				"travel-notouch": TL_FLOOR_FLAGS.NOTOUCH,
				"travel-noadj": TL_FLOOR_FLAGS.NOADJ,
				"travel-cwfloor": TL_FLOOR_FLAGS.CWFLOOR
			}[this.inputMode];
			if (floorFlag) {
				var wasBarFlag = cell.isBar();
				if (this.inputData === null) {
					this.inputData =
						this.btn === "right" || cell.hasFloorFlag(floorFlag) ? 0 : 1;
				}
				if (this.inputData === 1) {
					cell.setFloorFlag(floorFlag);
				} else {
					cell.removeFloorFlag(floorFlag);
				}
				if (wasBarFlag && floorFlag === TL_FLOOR_FLAGS.BAR && !cell.isBar()) {
					this.board.relocateEndpointsFromClearedBar(cell);
				}
				cell.draw();
				this.mouseCell = cell;
				return;
			}
			var clue = {
				"travel-white": 3,
				"travel-black": 4,
				"travel-dotw": 7,
				"travel-dotb": 8
			}[this.inputMode];
			if (!clue) {
				return;
			}
			if (this.inputData === null) {
				this.inputData = this.btn === "right" || cell.qnum === clue ? 0 : 1;
			}
			var wasBar = cell.isBar();
			if (this.inputData === 0) {
				cell.setQdir(0);
				cell.setQnum(-1);
				cell.setQnum2(-1);
				if (wasBar) {
					this.board.relocateEndpointsFromClearedBar(cell);
				}
				cell.draw();
				this.mouseCell = cell;
				return;
			}
			cell.setQdir(0);
			cell.setQnum2(-1);
			cell.setQnum(clue);
			if (wasBar && clue !== 1) {
				this.board.relocateEndpointsFromClearedBar(cell);
			}
			cell.draw();
			this.mouseCell = cell;
		},
		inputOrderClue: function() {
			if (!this.mousestart) {
				return;
			}
			var cell = this.getcell();
			if (cell.isnull) {
				return;
			}
			if (cell !== this.cursor.getc()) {
				this.setcursor(cell);
			}
			var wasBar = cell.isBar();
			if (this.btn === "right") {
				if (cell.qnum === 16 && cell.qnum2 > 0) {
					cell.setQnum2(cell.qnum2 - 1);
				} else {
					cell.setQnum(-1);
					cell.setQnum2(-1);
					cell.setQdir(0);
				}
			} else {
				if (cell.qnum !== 16) {
					cell.setQnum(16);
					cell.setQnum2(0);
					cell.setQdir(0);
				} else {
					cell.setQnum2(Math.min((cell.qnum2 >= 0 ? cell.qnum2 : 0) + 1, 51));
				}
			}
			if (wasBar && !cell.isBar()) {
				this.board.relocateEndpointsFromClearedBar(cell);
			}
			cell.draw();
			this.mousereset();
		},
		inputDirectedClue: function() {
			if (this.mousestart) {
				this.directedCluePlacedOnStart = false;
				this.inputDirectedArrow(true);
			} else if (this.mousemove) {
				if (this.notInputted() || this.directedCluePlacedOnStart) {
					this.inputDirectedArrow(false);
				}
			} else if (this.mouseend && this.notInputted()) {
				if (
					!this.directedCluePlacedOnStart &&
					this.prevPos.getc() === this.getcell()
				) {
					this.inputDirectedNumber();
				}
			}
		},
		inputDirectedArrow: function(onStart) {
			var pos = this.getpos(0);
			var type = this.inputMode === "travel-yajilin" ? 14 : 15;
			var cell = pos.getc();

			if (
				onStart &&
				this.btn === "left" &&
				!cell.isnull &&
				cell.qnum !== type
			) {
				if (cell !== this.cursor.getc()) {
					this.setcursor(cell);
				}
				cell.setQnum(type);
				cell.setQnum2(0);
				cell.setQdir(cell.qdir || cell.UP);
				cell.draw();
				this.directedCluePlacedOnStart = true;
			}

			if (this.prevPos.equals(pos)) {
				return;
			}

			cell = this.prevPos.getc();
			if (!cell.isnull && cell.qnum === type) {
				var dir = this.prevPos.getdir(pos, 2);
				if (dir !== cell.NDIR) {
					cell.setQdir(cell.qdir !== dir ? dir : 0);
					cell.draw();
				}
			}
			this.prevPos = pos;
		},
		inputDirectedNumber: function() {
			var cell = this.getcell();
			if (cell.isnull) {
				return;
			}
			if (cell !== this.cursor.getc()) {
				this.setcursor(cell);
			}
			var wasBar = cell.isBar();
			var clueType = this.inputMode === "travel-yajilin" ? 14 : 15;
			var current = cell.qnum === clueType ? cell.qnum2 : -1;
			var next = this.getNewNumber(
				{
					getmaxnum: function() {
						return 51;
					},
					getminnum: function() {
						return 0;
					},
					disInputHatena: true,
					qsub: 0
				},
				current
			);
			if (next === -1) {
				cell.setQnum(-1);
				cell.setQnum2(-1);
				cell.setQdir(0);
			} else {
				cell.setQnum(clueType);
				cell.setQnum2(next);
				cell.setQdir(cell.qdir || cell.UP);
			}
			if (wasBar && !cell.isBar()) {
				this.board.relocateEndpointsFromClearedBar(cell);
			}
			cell.draw();
			this.mousereset();
		},
		inputCrossClue: function() {
			if (!this.mousestart) {
				return;
			}
			var cross = this.getpos(0.25).getx();
			if (cross.isnull) {
				return;
			}
			if (cross !== this.cursor.getx()) {
				this.setcursor(cross);
			}

			if (this.inputMode === "travel-slither") {
				if (this.btn === "right") {
					cross.setQnum(cross.qnum >= 0 && cross.qnum <= 4 ? cross.qnum - 1 : -1);
				} else {
					cross.setQnum(cross.qnum >= 0 && cross.qnum < 4 ? cross.qnum + 1 : 0);
				}
			} else {
				var clue = {
					"travel-div1": 11,
					"travel-div2": 12,
					"travel-div3": 13
				}[this.inputMode];
				if (this.btn === "right") {
					cross.setQnum(-1);
				} else {
					cross.setQnum(cross.qnum !== clue ? clue : -1);
				}
			}
			cross.draw();
			this.mousereset();
		},

		inputBorderClue: function() {
			if (!this.mousestart && !this.mousemove) {
				return;
			}
			var pos = this.getpos(0.35);
			if (this.prevPos.equals(pos)) {
				return;
			}
			var border = this.prevPos.getborderobj(pos);
			if (border.isnull || !border.inside) {
				this.prevPos = pos;
				return;
			}
			var ques =
				this.inputMode === "travel-required"
					? TL_BORDER_CLUES.REQUIRED
					: this.inputMode === "country"
						? TL_BORDER_CLUES.COUNTRY
						: TL_BORDER_CLUES.BLOCK;
			if (this.inputData === null) {
				this.inputData = border.ques !== ques ? ques : 0;
			}
			border.setQues(this.inputData);
			border.draw();
			this.prevPos = pos;
			if (this.mouseend) {
				this.mousereset();
			}
		},

		inputClearClue: function() {
			if (!this.mousestart && !this.mousemove) {
				return;
			}
			if (this.clearCrossClueAtPointer()) {
				return;
			}
			this.clearDraggedBorderClue();
			if (!this.clearCellClueAtPointer()) {
				this.clearBorderClueAtPointer();
			}
		},
		clearCrossClueAtPointer: function() {
			var cross = this.getpos(0.25).getx();
			if (!cross.isnull) {
				if (cross === this.mouseCell) {
					return true;
				}
				if (cross !== this.cursor.getx()) {
					this.setcursor(cross);
				}
				cross.setQnum(-1);
				cross.draw();
				this.mouseCell = cross;
				return true;
			}
			return false;
		},
		clearDraggedBorderClue: function() {
			var borderPos = this.getpos(0.35);
			if (this.prevPos.equals(borderPos)) {
				return false;
			}
			var border = this.prevPos.getborderobj(borderPos);
			this.prevPos = borderPos;
			if (
				border.isnull ||
				!border.isTravelLineBoundaryArrow() ||
				border === this.mouseCell
			) {
				return false;
			}
			border.setQues(0);
			border.setQnum(-1);
			border.draw();
			this.mouseCell = border;
			return true;
		},
		clearCellClueAtPointer: function() {
			var cellPos = this.getpos(0);
			var cell = cellPos.getc();
			if (!cell.isnull) {
				if (cell === this.mouseCell) {
					return true;
				}
				if (cell !== this.cursor.getc()) {
					this.setcursor(cell);
				}
				var wasBar = cell.isBar();
				cell.setQnum(-1);
				cell.setQnum2(-1);
				cell.setQdir(0);
				cell.setQues(0);
				if (wasBar) {
					this.board.relocateEndpointsFromClearedBar(cell);
				}
				cell.draw();
				this.mouseCell = cell;
				return true;
			}
			return false;
		},
		clearBorderClueAtPointer: function() {
			var border = this.getborder(0.35);
			if (
				border.isnull ||
				!border.isTravelLineBoundaryArrow() ||
				border === this.mouseCell
			) {
				return false;
			}
			border.setQues(0);
			border.setQnum(-1);
			border.draw();
			this.mouseCell = border;
			return true;
		},

		inputNoPassAux: function() {
			if (!this.mousestart && !this.mouseend) {
				return;
			}
			var cell = this.getcell();
			if (cell.isnull) {
				return;
			}
			if (this.inputData === null) {
				this.inputData = cell.qsub === 2 ? 0 : 2;
			}
			cell.setQsub(this.inputData);
			cell.draw();
			this.mouseCell = cell;
			this.mousereset();
		}
	},

	KeyEvent: {
		enablemake: true,
		getTravelKeyboardCrossClueType: function(cross) {
			if (cross.isSlither()) {
				return "slither";
			}
			return this.puzzle.mouse.inputMode === "travel-slither" ? "slither" : null;
		},
		getTravelKeyboardCellClueType: function(cell) {
			switch (this.puzzle.mouse.inputMode) {
				case "travel-yajilin":
					return 14;
				case "travel-cw":
					return 15;
				case "travel-order":
					return 16;
			}
			if (cell.isYajilin()) {
				return 14;
			}
			if (cell.isCw()) {
				return 15;
			}
			if (cell.isOrder()) {
				return 16;
			}
			return null;
		},
		keyinputTravelCrossNumber: function(cross, ca) {
			if (cross.isnull) {
				return false;
			}
			var current = cross.qnum >= 0 ? cross.qnum : -1;
			var next = this.getNewNumber(cross, ca, current);
			if (next === null) {
				return false;
			}
			cross.setQnum(next);
			cross.draw();
			this.prev = cross;
			this.cancelDefault = true;
			return true;
		},
		keyinputTravelNumber: function(cell, ca, clueType, withDirection) {
			var current = cell.qnum === clueType ? cell.qnum2 : -1;
			var next = null;
			var max = cell.board.cell.length;
			if ("0" <= ca && ca <= "9") {
				var num = +ca;
				if (current <= 0 || current * 10 + num > max || this.prev !== cell) {
					current = 0;
				}
				next = current * 10 + num;
				if (next > max) {
					next = null;
				}
			} else if (ca === " " || ca === "BS" || ca === "-") {
				next = -1;
			}
			if (next === null) {
				return false;
			}
			if (next === -1) {
				cell.setQnum(-1);
				cell.setQnum2(-1);
				cell.setQdir(0);
			} else {
				cell.setQnum(clueType);
				cell.setQnum2(next);
				cell.setQdir(withDirection ? cell.qdir || cell.UP : 0);
			}
			cell.draw();
			this.prev = cell;
			this.cancelDefault = true;
			return true;
		},
		keyinput: function(ca) {
			var cross = this.cursor.getx();
			if (
				!cross.isnull &&
				this.getTravelKeyboardCrossClueType(cross) === "slither" &&
				this.keyinputTravelCrossNumber(cross, ca)
			) {
				return;
			}

			var cell = this.cursor.getc();
			if (cell.isnull) {
				return;
			}
			var clueType = this.getTravelKeyboardCellClueType(cell);
			if ((clueType === 14 || clueType === 15) && this.key_inputdirec(ca)) {
				return;
			}
			if (
				(clueType === 14 && this.keyinputTravelNumber(cell, ca, 14, true)) ||
				(clueType === 15 && this.keyinputTravelNumber(cell, ca, 15, true)) ||
				(clueType === 16 && this.keyinputTravelNumber(cell, ca, 16, false))
			) {
				return;
			}
			var qnum = null;
			var nextInputMode = null;
			switch (ca) {
				case "x":
					var wasBar = cell.isBar();
					cell.toggleFloorFlag(TL_FLOOR_FLAGS.BAR);
					if (wasBar && !cell.isBar()) {
						cell.board.relocateEndpointsFromClearedBar(cell);
					}
					cell.draw();
					return;
				case "i":
					cell.toggleFloorFlag(TL_FLOOR_FLAGS.ICE);
					cell.draw();
					return;
				case "w":
					qnum = 3;
					break;
				case "b":
					qnum = 4;
					break;
				case "t":
					cell.toggleFloorFlag(TL_FLOOR_FLAGS.NOTOUCH);
					cell.draw();
					return;
				case "a":
					cell.toggleFloorFlag(TL_FLOOR_FLAGS.NOADJ);
					cell.draw();
					return;
				case "o":
					qnum = 7;
					break;
				case "p":
					qnum = 8;
					break;
					case "s":
						cell.toggleFloorFlag(TL_FLOOR_FLAGS.SLOOP);
						cell.draw();
						return;
					case "y":
						qnum = 14;
						nextInputMode = "travel-yajilin";
						break;
				case "c":
						qnum = 15;
						nextInputMode = "travel-cw";
						break;
					case "g":
						cell.toggleFloorFlag(TL_FLOOR_FLAGS.CWFLOOR);
						cell.draw();
						return;
					case "r":
						qnum = 16;
						nextInputMode = "travel-order";
						break;
					case " ":
				case "BS":
				case "-":
					qnum = -1;
					break;
			}
			if (qnum !== null) {
				var wasBar = cell.isBar();
				cell.setQnum(qnum);
				if (qnum === 14 || qnum === 15) {
					cell.setQnum2(cell.qnum2 >= 0 ? cell.qnum2 : 0);
					cell.setQdir(cell.qdir || cell.UP);
				} else if (qnum === 16) {
					cell.setQnum2(cell.qnum2 >= 0 ? cell.qnum2 : 0);
					cell.setQdir(0);
				} else {
					cell.setQnum2(-1);
					cell.setQdir(0);
				}
				if (wasBar && !cell.isBar()) {
					cell.board.relocateEndpointsFromClearedBar(cell);
				}
				if (nextInputMode) {
					this.puzzle.mouse.setInputMode(nextInputMode);
				}
				cell.draw();
			}
		}
	},

	TargetCursor: {
		setminmax_customize: function() {
			var bd = this.board;
			this.minx = bd.minbx;
			this.miny = bd.minby;
			this.maxx = bd.maxbx;
			this.maxy = bd.maxby;
		}
	},

	Border: {
		enableLineNG: true,
		isTravelLineBoundaryArrow: function() {
			return this.qnum >= this.UP && this.qnum <= this.RT;
		},
		getTravelLineBoundaryArrow: function() {
			return this.isTravelLineBoundaryArrow() ? this.qnum : this.NDIR;
		},
		isCountryBorder: function() {
			return this.ques === TL_BORDER_CLUES.COUNTRY;
		},
		isRequiredLine: function() {
			return this.ques === TL_BORDER_CLUES.REQUIRED;
		},
		isBlockedBorder: function() {
			return this.ques === TL_BORDER_CLUES.BLOCK;
		},
		isDivideSeparator: function() {
			return (
				this.isLine() ||
				this.isCountryBorder() ||
				this.isBlockedBorder()
			);
		},
		getArrow: function() {
			return this.qdir;
		},
		setArrow: function(val) {
			this.setQdir(val);
		},
		isArrow: function() {
			return this.qdir > 0;
		},
		isLine: function() {
			return this.line > 0 || this.isRequiredLine();
		},
		setLine: function() {
			if (this.isBlockedBorder()) {
				return;
			}
			this.setLineVal(1);
			if (this.qsub === 2) {
				this.setQsub(0);
			}
		},
		setPeke: function() {
			if (this.isRequiredLine()) {
				return;
			}
			this.setLineVal(0);
			this.setQsub(2);
		},
		removeLine: function() {
			if (this.isRequiredLine()) {
				if (this.qsub === 2) {
					this.setQsub(0);
				}
				return;
			}
			this.setLineVal(0);
			if (this.qsub === 2) {
				this.setQsub(0);
			}
		},
		removeLineAndQsub: function() {
			if (this.isRequiredLine()) {
				this.setQsub(0);
				return;
			}
			this.setLineVal(0);
			this.setQsub(0);
		},
		isLineNG: function() {
			if (this.isBlockedBorder()) {
				return true;
			}
			var obj1 = this.sidecell[0];
			var obj2 = this.sidecell[1];
			if (this.isVert()) {
				return (
					(obj1.group === "cell" && obj1.noLP(obj1.RT)) ||
					(obj2.group === "cell" && obj2.noLP(obj2.LT))
				);
			}
			return (
				(obj1.group === "cell" && obj1.noLP(obj1.DN)) ||
				(obj2.group === "cell" && obj2.noLP(obj2.UP))
			);
		}
	},
	Cross: {
		maxnum: 13,
		minnum: 0,
		isSlither: function() {
			return this.qnum >= 0 && this.qnum <= 4;
		},
		getDivideType: function() {
			return this.qnum >= 11 && this.qnum <= 13 ? this.qnum - 10 : 0;
		}
	},

	Cell: {
		maxnum: 16,
		minnum: 1,
		prehook: {
			qnum2: function() {
				return false;
			}
		},

		hasFloorFlag: function(flag) {
			return !!(this.ques & flag);
		},
		toggleFloorFlag: function(flag) {
			this.setQues(this.ques ^ flag);
		},
		removeFloorFlag: function(flag) {
			this.setQues(this.ques & ~flag);
		},
		setFloorFlag: function(flag) {
			this.setQues(this.ques | flag);
		},
		isClockwiseTurn: function(prev, next) {
			if (prev === null || next === null || prev === undefined || next === undefined) {
				return true;
			}
			var dx1 = this.bx - this.board.cell[prev].bx;
			var dy1 = this.by - this.board.cell[prev].by;
			var dx2 = this.board.cell[next].bx - this.bx;
			var dy2 = this.board.cell[next].by - this.by;
			return dx1 * dy2 - dy1 * dx2 > 0;
		},
			noLP: function() {
				return this.isBar() && !this.board.isBarEndpointCell(this);
			},
		isOnBoardEdge: function() {
			return (
				this.adjacent.top.group !== "cell" ||
				this.adjacent.bottom.group !== "cell" ||
				this.adjacent.left.group !== "cell" ||
				this.adjacent.right.group !== "cell"
			);
		},
		isBar: function() {
			return this.hasFloorFlag(TL_FLOOR_FLAGS.BAR);
		},
		isIce: function() {
			return this.qnum === 2 || this.hasFloorFlag(TL_FLOOR_FLAGS.ICE);
		},
		isWhitePearl: function() {
			return this.qnum === 3;
		},
		isBlackPearl: function() {
			return this.qnum === 4;
		},
		isNoTouch: function() {
			return this.qnum === 5 || this.hasFloorFlag(TL_FLOOR_FLAGS.NOTOUCH);
		},
		isNoAdj: function() {
			return this.qnum === 6 || this.hasFloorFlag(TL_FLOOR_FLAGS.NOADJ);
		},
		isDotWhite: function() {
			return this.qnum === 7;
		},
		isDotBlack: function() {
			return this.qnum === 8;
		},
		isSloop: function() {
			return this.qnum === 9 || this.hasFloorFlag(TL_FLOOR_FLAGS.SLOOP);
		},
		isYajilin: function() {
			return this.qnum === 14;
		},
		isCw: function() {
			return this.qnum === 15;
		},
		isCwFloor: function() {
			return this.hasFloorFlag(TL_FLOOR_FLAGS.CWFLOOR);
		},
		isOrder: function() {
			return this.qnum === 16;
		},
		isLineStraightTravel: function() {
			return (
				(this.adjborder.top.isLine() && this.adjborder.bottom.isLine()) ||
				(this.adjborder.left.isLine() && this.adjborder.right.isLine())
			);
		},
		isLineCurveTravel: function() {
			return this.lcnt === 2 && !this.isLineStraightTravel();
		}
	},

	Board: {
		cols: 8,
		rows: 8,
		hasborder: 2,
		hasexcell: 2,
		hascross: 1,

		arrowin: null,
		arrowout: null,

		createExtraObject: function() {
			var classes = this.klass;
			this.arrowin = new classes.InAddress(2, 0);
			this.arrowout = new classes.OutAddress(4, 0);
			this.arrowin.partner = this.arrowout;
			this.arrowout.partner = this.arrowin;
		},
		initExtraObject: function(col, row) {
			this.disableInfo();
			if (col >= 3) {
				this.arrowin.init(1, 0);
				this.arrowout.init(5, 0);
			} else {
				this.arrowin.init(1, 0);
				this.arrowout.init(1, 2 * row);
			}
			this.enableInfo();
		},
		exchangeinout: function() {
			var oldin = this.arrowin.getState();
			var oldout = this.arrowout.getState();
			var oldinborder = this.arrowin.onborder()
				? this.arrowin.getb()
				: this.emptyborder;
			var oldoutborder = this.arrowout.onborder()
				? this.arrowout.getb()
				: this.emptyborder;
			if (!oldinborder.isnull) {
				oldinborder.setArrow(0);
			}
			if (!oldoutborder.isnull && oldoutborder !== oldinborder) {
				oldoutborder.setArrow(0);
			}
			this.arrowin.setState(oldout, { skipArrowClear: true });
			this.arrowout.setState(oldin, { skipArrowClear: true });

			this.arrowin.draw();
			this.arrowout.draw();
		},
		getEntryCellByBorder: function(border) {
			return border.sidecell[0].group === "cell"
				? border.sidecell[0]
				: border.sidecell[1];
		},
		getEntryCell: function(address) {
			if (address.oncell()) {
				return address.getc();
			}
			return this.getEntryCellByBorder(address.getb());
		},
		isInternalEndpointCell: function(cell) {
			if (cell.isnull) {
				return false;
			}
			return (
				(this.arrowin.oncell() && this.arrowin.getc() === cell) ||
				(this.arrowout.oncell() && this.arrowout.getc() === cell)
			);
		},
		isBarEndpointCell: function(cell) {
			if (cell.isnull || !cell.isBar()) {
				return false;
			}
			var startCell = this.getEntryCell(this.arrowin);
			var goalCell = this.getEntryCell(this.arrowout);
			return startCell === cell || goalCell === cell;
		},
		getEndpointArrowDir: function(type, border) {
			var bd = this;
			var reverse = this.getEntryCellByBorder(border).isBar();
			var resolvedType = reverse
				? type === "in"
					? "out"
					: "in"
				: type;
			if (resolvedType === "in") {
				if (border.by === bd.maxby - 2) {
					return border.UP;
				} else if (border.by === bd.minby + 2) {
					return border.DN;
				} else if (border.bx === bd.maxbx - 2) {
					return border.LT;
				} else if (border.bx === bd.minbx + 2) {
					return border.RT;
				}
			} else {
				if (border.by === bd.minby + 2) {
					return border.UP;
				} else if (border.by === bd.maxby - 2) {
					return border.DN;
				} else if (border.bx === bd.minbx + 2) {
					return border.LT;
				} else if (border.bx === bd.maxbx - 2) {
					return border.RT;
				}
			}
			return border.NDIR;
		},
		isEndpointRelocationBorder: function(border, partnerBorder) {
			if (border.isnull || (partnerBorder && border === partnerBorder)) {
				return false;
			}
			return !this.getEntryCellByBorder(border).isBar();
		},
		getEndpointRelocationBorder: function(type, partnerBorder) {
			var border =
				type === "in"
					? this.getb(1, 0)
					: this.cols >= 3
						? this.getb(5, 0)
						: this.getb(1, 2 * this.rows);
			if (this.isEndpointRelocationBorder(border, partnerBorder)) {
				return border;
			}

			for (var x = 1; x <= 2 * this.cols - 1; x += 2) {
				border = this.getb(x, 0);
				if (this.isEndpointRelocationBorder(border, partnerBorder)) {
					return border;
				}
			}
			for (var x2 = 1; x2 <= 2 * this.cols - 1; x2 += 2) {
				border = this.getb(x2, 2 * this.rows);
				if (this.isEndpointRelocationBorder(border, partnerBorder)) {
					return border;
				}
			}
			for (var y = 1; y <= 2 * this.rows - 1; y += 2) {
				border = this.getb(0, y);
				if (this.isEndpointRelocationBorder(border, partnerBorder)) {
					return border;
				}
			}
			for (var y2 = 1; y2 <= 2 * this.rows - 1; y2 += 2) {
				border = this.getb(2 * this.cols, y2);
				if (this.isEndpointRelocationBorder(border, partnerBorder)) {
					return border;
				}
			}
			return this.emptyborder;
		},
		relocateEndpointFromClearedBar: function(type, cell) {
			var address = type === "in" ? this.arrowin : this.arrowout;
			if (this.getEntryCell(address) !== cell) {
				return;
			}
			var target = this.getEndpointRelocationBorder(type, address.partner.getb());
			if (target.isnull) {
				return;
			}
			var oldBorder = address.onborder() ? address.getb() : this.emptyborder;
			if (!oldBorder.isnull) {
				oldBorder.setArrow(0);
				oldBorder.removeLine();
			}
			address.set(target);
			if (!oldBorder.isnull) {
				oldBorder.draw();
			}
			address.draw();
		},
		relocateEndpointsFromClearedBar: function(cell) {
			this.relocateEndpointFromClearedBar("in", cell);
			this.relocateEndpointFromClearedBar("out", cell);
		},
		normalizeLegacyFloorClues: function() {
			var flags = {
				1: TL_FLOOR_FLAGS.BAR,
				2: TL_FLOOR_FLAGS.ICE,
				5: TL_FLOOR_FLAGS.NOTOUCH,
				6: TL_FLOOR_FLAGS.NOADJ,
				9: TL_FLOOR_FLAGS.SLOOP
			};
			for (var i = 0; i < this.cell.length; i++) {
				var cell = this.cell[i];
				if (flags[cell.qnum]) {
					cell.setFloorFlag(flags[cell.qnum]);
					cell.qnum = -1;
				}
			}
		},
		getStartCell: function() {
			return this.getEntryCell(this.arrowin);
		},
		getGoalCell: function() {
			return this.getEntryCell(this.arrowout);
		}
	},
	BoardExec: {
		adjustBoardData: function(key, d) {
			var bd = this.board;
			this.adjustBorderArrow(key, d);
			if (key & this.TURNFLIP) {
				var trans = this.getTranslateDir(key);
				for (var i = 0; i < bd.border.length; i++) {
					var border = bd.border[i];
					if (border.isTravelLineBoundaryArrow()) {
						border.qnum = trans[border.qnum] || border.qnum;
					}
				}
			}
			this.posinfo_in = bd.arrowin.getState();
			this.posinfo_out = bd.arrowout.getState();
			this.adjustEndpointState(key, d, this.posinfo_in);
			this.adjustEndpointState(key, d, this.posinfo_out);
		},
		adjustBoardData2: function() {
			var bd = this.board;
			bd.disableInfo();
			bd.arrowin.setState(this.posinfo_in, { skipArrowClear: true });
			bd.arrowout.setState(this.posinfo_out, { skipArrowClear: true });
			bd.enableInfo();
		},
		adjustEndpointState: function(key, d, info) {
			if (info.mode === "cell") {
				var posinfo = this.getAfterPos(key, d, this.board.getc(info.bx, info.by));
				info.bx = posinfo.pos.bx;
				info.by = posinfo.pos.by;
				if (key & this.TURNFLIP) {
					var trans = this.getTranslateDir(key);
					info.dir = trans[info.dir] || info.dir;
				}
			} else {
				var posinfo2 = this.getAfterPos(key, d, this.board.getb(info.bx, info.by));
				info.bx = posinfo2.pos.bx;
				info.by = posinfo2.pos.by;
			}
		}
	},
	OperationManager: {
		addExtraOperation: function() {
			this.operationlist.push(this.klass.InOutOperation);
		}
	},

	LineGraph: {
		enabled: true,
		makeClist: true,
		isLineCross: true,
		relation: { "border.line": "link", "border.ques": "link" },
		iscrossing: function(cell) {
			return cell.isIce() || cell.isCwFloor();
		},
		rebuild2: function() {
			var excells = this.board.excell;
			for (var c = 0; c < excells.length; c++) {
				this.setComponentRefs(excells[c], null);
				this.resetObjNodeList(excells[c]);
			}

			this.common.rebuild2.call(this);
		}
	},

	"InOutAddress:Address": {
		type: "",
		partner: null,
		dir: 0,

		init: function(bx, by) {
			this.bx = bx;
			this.by = by;
			this.dir = 0;
			if (!!this.board && this.onborder()) {
				this.setarrow(this.getb());
			}
			return this;
		},
		oncell: function() {
			return !!(this.bx & 1 && this.by & 1);
		},
		onborder: function() {
			return !!((this.bx + this.by) & 1);
		},
		getc: function() {
			return this.oncell() ? this.board.getc(this.bx, this.by) : this.board.emptycell;
		},
		getb: function() {
			return this.onborder() ? this.board.getb(this.bx, this.by) : this.board.emptyborder;
		},
		getdir: function() {
			return this.oncell() ? this.dir : this.board.getEndpointArrowDir(this.type, this.getb());
		},
		getState: function() {
			return {
				mode: this.oncell() ? "cell" : "border",
				bx: this.bx,
				by: this.by,
				dir: this.dir
			};
		},
		setState: function(state, options) {
			if (!state) {
				return;
			}
			if (state.mode === "cell") {
				this.set(this.board.getc(state.bx, state.by), state.dir, options);
			} else {
				this.set(this.board.getb(state.bx, state.by), null, options);
			}
		},

		getid: function() {
			return this.onborder() ? this.getb().id : -1;
		},
		setid: function(id) {
			this.input(this.board.border[id]);
		},

		input: function(pos, dir) {
			if (pos.group === "cell") {
				if (this.partner.oncell() && this.partner.equals(pos)) {
					var oldstate = this.getState();
					this.partner.setState(oldstate);
					if (!this.oncell() || !this.equals(pos) || this.dir !== dir) {
						this.set(pos, dir);
					}
					return;
				}
				if (!this.oncell() || !this.equals(pos) || this.dir !== dir) {
					this.set(pos, dir);
				}
			} else {
				if (!this.partner.equals(pos)) {
					if (!this.equals(pos)) {
						this.set(pos);
					}
				} else {
					this.board.exchangeinout();
				}
			}
		},
		set: function(pos, dir, options) {
			var pos0 = this.getaddr();
			var oldstate = this.getState();
			var newmode = pos.group === "cell" ? "cell" : "border";
			var newdir = newmode === "cell" ? dir || this.NDIR : 0;
			var moved =
				oldstate.mode !== newmode ||
				oldstate.bx !== pos.bx ||
				oldstate.by !== pos.by ||
				(newmode === "cell" && oldstate.dir !== newdir);
			if (moved && !(options && options.skipArrowClear)) {
				this.clearOldBorderArrow(oldstate, pos);
			}
			this.addOpe(oldstate, {
				mode: newmode,
				bx: pos.bx,
				by: pos.by,
				dir: newdir
			});

			this.bx = pos.bx;
			this.by = pos.by;
			this.dir = newdir;
			if (pos.group === "border") {
				this.setarrow(this.getb());
			}

			if (!!this.puzzle.painter && !this.puzzle.painter.suspended) {
				this.puzzle.redraw();
			} else {
				pos0.drawaround();
				this.drawaround();
			}
		},

		clearOldBorderArrow: function(oldstate, newpos) {
			if (oldstate.mode !== "border") {
				return;
			}
			if (oldstate.bx === newpos.bx && oldstate.by === newpos.by) {
				return;
			}
			var oldborder = this.getb();
			if (oldborder.isnull) {
				return;
			}
			if (
				this.partner &&
				this.partner.onborder() &&
				this.partner.equals(oldborder)
			) {
				return;
			}
			oldborder.setArrow(0);
		},

		addOpe: function(oldstate, newstate) {
			if (
				oldstate.mode === newstate.mode &&
				oldstate.bx === newstate.bx &&
				oldstate.by === newstate.by &&
				oldstate.dir === newstate.dir
			) {
				return;
			}
			this.puzzle.opemgr.add(
				new this.klass.InOutOperation(this.type, oldstate, newstate)
			);
		}
	},
	"InAddress:InOutAddress": {
		type: "in",

		setarrow: function(border) {
			border.setArrow(this.board.getEndpointArrowDir("in", border));
		}
	},
	"OutAddress:InOutAddress": {
		type: "out",

		setarrow: function(border) {
			border.setArrow(this.board.getEndpointArrowDir("out", border));
		}
	},
	"InOutOperation:Operation": {
		property: "",

		setData: function(property, from, to) {
			this.property = property;
			this.from = from;
			this.to = to;
		},
		decode: function(strs) {
			if (strs[0] !== "PI" && strs[0] !== "PO") {
				return false;
			}
			this.property = strs[0] === "PI" ? "in" : "out";
			this.from = {
				mode: strs[1],
				bx: +strs[2],
				by: +strs[3],
				dir: +strs[4]
			};
			this.to = {
				mode: strs[5],
				bx: +strs[6],
				by: +strs[7],
				dir: +strs[8]
			};
			return true;
		},
		toString: function() {
			return [
				this.property === "in" ? "PI" : "PO",
				this.from.mode,
				this.from.bx,
				this.from.by,
				this.from.dir,
				this.to.mode,
				this.to.bx,
				this.to.by,
				this.to.dir
			].join(",");
		},

		undo: function() {
			this.exec(this.from);
		},
		redo: function() {
			this.exec(this.to);
		},
		exec: function(state) {
			var bd = this.board;
			if (this.property === "in") {
				bd.arrowin.setState(state);
			} else if (this.property === "out") {
				bd.arrowout.setState(state);
			}
		}
	},

	Graphic: {
		irowake: true,
		gridcolor_type: "LIGHT",
		margin: 0.35,
		icecolor: "rgb(163, 216, 255)",
		castleWallClueColor: "rgb(0, 96, 192)",
		travellineSolverLineColor: "rgba(64, 128, 255, 0.55)",
		travellineSolverPekeColor: "rgba(64, 128, 255, 0.8)",
		drawSolverOverlayInPaintPost: false,

		paint: function() {
			this._travelLineColorMap = null;
			this.drawBGCells();
			this.drawGrid();
			this.drawBorders();
			this.drawArrowNumbers();
			this.drawLines();
			this.drawPekes();
			this.drawSolverOverlayLines();
			this.drawSolverOverlayPekes();
			this.drawSolverOverlayCellCrosses();
			this.drawBorderAuxDir();
			this.drawMBs();
			this.drawCellClues();
			this.drawBorderArrows();
			this.drawTravelLineBoundaryArrows();
			this.drawChassis();
			this.drawBoxBorders(true);
			this.drawCrossClues();
			this.drawTarget();
			this.drawInOut();
		},

		getCanvasCols: function() {
			var bd = this.board;
			var cols = this.getBoardCols() + 2 * this.margin;
			if (this.puzzle.playeronly) {
				if (bd.arrowin.bx === bd.minbx + 2 || bd.arrowout.bx === bd.minbx + 2) {
					cols += 1.2;
				}
				if (bd.arrowin.bx === bd.maxbx - 2 || bd.arrowout.bx === bd.maxbx - 2) {
					cols += 1.2;
				}
			} else {
				cols += 1;
			}
			return cols;
		},
		getCanvasRows: function() {
			var bd = this.board;
			var rows = this.getBoardRows() + 2 * this.margin;
			if (this.puzzle.playeronly) {
				if (bd.arrowin.by === bd.minby + 2 || bd.arrowout.by === bd.minby + 2) {
					rows += 0.7;
				}
				if (bd.arrowin.by === bd.maxby - 2 || bd.arrowout.by === bd.maxby - 2) {
					rows += 0.7;
				}
			} else {
				rows += 1;
			}
			return rows;
		},
		getBoardCols: function() {
			var bd = this.board;
			return (bd.maxbx - bd.minbx) / 2 - 2;
		},
		getBoardRows: function() {
			var bd = this.board;
			return (bd.maxby - bd.minby) / 2 - 2;
		},
		getOffsetCols: function() {
			var bd = this.board;
			var cols = 0;
			if (this.puzzle.playeronly) {
				if (bd.arrowin.bx === bd.minbx + 2 || bd.arrowout.bx === bd.minbx + 2) {
					cols += 0.6;
				}
				if (bd.arrowin.bx === bd.maxbx - 2 || bd.arrowout.bx === bd.maxbx - 2) {
					cols -= 0.6;
				}
			}
			return cols;
		},
		getOffsetRows: function() {
			var bd = this.board;
			var rows = 0;
			if (this.puzzle.playeronly) {
				if (bd.arrowin.by === bd.minby + 2 || bd.arrowout.by === bd.minby + 2) {
					rows += 0.35;
				}
				if (bd.arrowin.by === bd.maxby - 2 || bd.arrowout.by === bd.maxby - 2) {
					rows -= 0.35;
				}
			}
			return rows;
		},

		mixTravelFloorColor: function(colors) {
			var totalR = 0;
			var totalG = 0;
			var totalB = 0;
			var totalA = 0;
			var count = 0;
			for (var i = 0; i < colors.length; i++) {
				var match = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/.exec(
					colors[i]
				);
				if (!match) {
					continue;
				}
				totalR += +match[1];
				totalG += +match[2];
				totalB += +match[3];
				totalA += match[4] !== void 0 ? +match[4] : 1;
				count++;
			}
			var len = count || 1;
			var avgA = totalA / len;
			if (avgA >= 0.999) {
				return (
					"rgb(" +
					Math.round(totalR / len) +
					"," +
					Math.round(totalG / len) +
					"," +
					Math.round(totalB / len) +
					")"
				);
			}
			return (
				"rgba(" +
				Math.round(totalR / len) +
				"," +
				Math.round(totalG / len) +
				"," +
				Math.round(totalB / len) +
				"," +
				avgA.toFixed(3).replace(/0+$/, "").replace(/\.$/, "") +
				")"
			);
		},
		getBGCellColor: function(cell) {
			var info = cell.error || cell.qinfo;
			if (cell.isCw()) {
				return info === 1 ? this.errbcolor1 : null;
			}
			var floors = [];
			if (cell.isBar()) {
				floors.push("rgba(160,160,160,0.55)");
			}
			if (cell.isIce()) {
				floors.push(this.icecolor);
			}
			if (cell.isNoTouch()) {
				floors.push("rgb(246, 207, 207)");
			}
			if (cell.isNoAdj()) {
				floors.push("rgb(255, 235, 153)");
			}
			if (cell.isSloop()) {
				floors.push("rgb(210,255,210)");
			}
			if (cell.isCwFloor()) {
				floors.push("rgb(214, 191, 255)");
			}
			if (floors.length) {
				return info === 1 ? this.errbcolor1 : this.mixTravelFloorColor(floors);
			}
			if (info === 1) {
				return this.errbcolor1;
			}
			return null;
		},

		getQuesNumberText: function(cell) {
			if (cell.isYajilin() || cell.isCw()) {
				return this.getNumberTextCore(Math.max(cell.qnum2, 0));
			}
			return "";
		},

		getQuesNumberColor: function(cell) {
			if (cell.isCw()) {
				return (cell.error || cell.qinfo) === 1
					? this.errcolor1
					: this.castleWallClueColor;
			}
			return (cell.error || cell.qinfo) === 1 ? this.errcolor1 : this.quescolor;
		},

		getBorderColor: function(border) {
			if (border.isCountryBorder && border.isCountryBorder()) {
				return this.quescolor;
			}
			if (border.isBlockedBorder && border.isBlockedBorder()) {
				return this.quescolor;
			}
			return null;
		},
		getTravelLineConnectedBorders: function(cell, border) {
			var adb = cell.adjborder;
			var lines = [];
			var dirs = ["top", "bottom", "left", "right"];
			for (var i = 0; i < dirs.length; i++) {
				var b = adb[dirs[i]];
				if (b.isLine()) {
					lines.push(b);
				}
			}
			if (cell.lcnt === 2) {
				return lines.filter(function(other) {
					return other !== border;
				});
			}
			if (cell.lcnt === 4 && (cell.isIce() || cell.isCwFloor())) {
				if (border === adb.top) {
					return adb.bottom.isLine() ? [adb.bottom] : [];
				}
				if (border === adb.bottom) {
					return adb.top.isLine() ? [adb.top] : [];
				}
				if (border === adb.left) {
					return adb.right.isLine() ? [adb.right] : [];
				}
				if (border === adb.right) {
					return adb.left.isLine() ? [adb.left] : [];
				}
				return [];
			}
			return lines.filter(function(other) {
				return other !== border;
			});
		},
		getTravelLineColorMap: function() {
			if (this._travelLineColorMap) {
				return this._travelLineColorMap;
			}
			var bd = this.board;
			var map = {};
			var visited = {};
			for (var i = 0; i < bd.border.length; i++) {
				var start = bd.border[i];
				if (!start.isLine() || visited[start.id]) {
					continue;
				}
				var queue = [start];
				var component = [];
				visited[start.id] = true;
				var head = 0;
				while (head < queue.length) {
					var border = queue[head++];
					component.push(border);
					for (var s = 0; s < 2; s++) {
						var cell = border.sidecell[s];
						if (cell.isnull || cell.lcnt === 0) {
							continue;
						}
						var nexts = this.getTravelLineConnectedBorders(cell, border);
						for (var n = 0; n < nexts.length; n++) {
							var next = nexts[n];
							if (!visited[next.id]) {
								visited[next.id] = true;
								queue.push(next);
							}
						}
					}
				}
				component.sort(function(a, b) {
					return a.id - b.id;
				});
				var color = null;
				for (var c = 0; c < component.length; c++) {
					if (component[c].path && component[c].path.color) {
						color = component[c].path.color;
						break;
					}
				}
				if (!color) {
					color = this.getNewLineColor();
				}
				for (var j = 0; j < component.length; j++) {
					map[component[j].id] = color;
				}
			}
			this._travelLineColorMap = map;
			return map;
		},
		getLineColor: function(border) {
			if (border.isRequiredLine && border.isRequiredLine()) {
				this.addlw = -this.lw / 3;
				return (border.error || border.qinfo) === 1 ? this.errlinecolor : "#7b3ff2";
			}
			if (border.isLine() && this.puzzle.execConfig("irowake")) {
				var info = border.error || border.qinfo;
				if (border.trial) {
					this.addlw = -this.lm;
				} else if (info === 1) {
					this.addlw = 1;
				} else {
					this.addlw = 0;
				}
				if (info === 1) {
					return this.errlinecolor;
				}
				if (info === -1) {
					return this.noerrcolor;
				}
				return (
					this.getTravelLineColorMap()[border.id] ||
					(border.trial ? this.linetrialcolor : this.linecolor)
				);
			}
			return this.common.getLineColor.call(this, border);
		},

		drawCellClues: function() {
			var g = this.vinc("cell_clue", "auto", true);
			var clist = this.range.cells;
			var rsize = this.cw * 0.3;
			g.lineWidth = Math.max(this.cw / 24, 1.5);

			for (var i = 0; i < clist.length; i++) {
				var cell = clist[i];
				var px = cell.bx * this.bw;
				var py = cell.by * this.bh;
				var qn = cell.qnum;

				g.vid = "c_order_" + cell.id;
				g.vhide();
				g.vid = "c_pearl_" + cell.id;
				if (qn === 3 || qn === 4) {
					g.fillStyle = qn === 4 ? this.quescolor : "white";
					g.strokeStyle = this.quescolor;
					g.shapeCircle(px, py, rsize);
					g.vid = "c_dot_" + cell.id;
					g.vhide();
				} else if (qn === 7 || qn === 8) {
					g.vid = "c_pearl_" + cell.id;
					g.vhide();
					g.vid = "c_dot_" + cell.id;
					g.fillStyle = qn === 8 ? this.quescolor : "white";
					g.strokeStyle = this.quescolor;
					g.shapeCircle(px, py, this.cw * 0.1);
				} else if (qn === 16) {
					g.vid = "c_pearl_" + cell.id;
					g.vhide();
					g.vid = "c_dot_" + cell.id;
					g.vhide();
					g.fillStyle = this.getQuesNumberColor(cell);
					g.vid = "c_order_" + cell.id;
					this.disptext(this.getNumberTextCore_letter(Math.max(cell.qnum2, 0) + 1), px, py, {
						ratio: 0.52
					});
				} else {
					g.vhide();
					g.vid = "c_dot_" + cell.id;
					g.vhide();
				}
			}
		},
		drawSolverOverlayLines: function() {
			var g = this.vinc("travelline_solver_line", "crispEdges");
			var blist = this.range.borders;
			var lm = Math.max(this.lm * 0.72, 1);

			for (var i = 0; i < blist.length; i++) {
				var border = blist[i];
				g.vid = "b_solver_line_" + border.id;
				if (
					border._travellineSolverState === "line" &&
					!border.isLine() &&
					border.qsub !== 2
				) {
					var px = border.bx * this.bw;
					var py = border.by * this.bh;
					var isvert = this.board.borderAsLine === border.isVert();
					g.fillStyle = this.travellineSolverLineColor;
					if (isvert) {
						g.fillRectCenter(px, py, lm, this.bh + lm);
					} else {
						g.fillRectCenter(px, py, this.bw + lm, lm);
					}
				} else {
					g.vhide();
				}
			}
		},
		drawSolverOverlayPekes: function() {
			var g = this.vinc("travelline_solver_peke", "auto", true);
			var size = this.cw * 0.13 + 1;
			if (size < 4) {
				size = 4;
			}
			g.lineWidth = Math.max((1 + this.cw / 45) | 0, 1);
			g.strokeStyle = this.travellineSolverPekeColor;

			var blist = this.range.borders;
			for (var i = 0; i < blist.length; i++) {
				var border = blist[i];
				g.vid = "b_solver_peke_" + border.id;
				if (
					border._travellineSolverState === "cross" &&
					!border.isLine() &&
					border.qsub !== 2
				) {
					g.strokeCross(border.bx * this.bw, border.by * this.bh, size - 1);
				} else {
					g.vhide();
				}
			}
		},
		drawSolverOverlayCellCrosses: function() {
			var g = this.vinc("travelline_solver_cell_cross", "auto", true);
			var size = this.cw * 0.35;
			g.lineWidth = Math.max((1 + this.cw / 45) | 0, 1);
			g.strokeStyle = this.travellineSolverPekeColor;

			var clist = this.range.cells;
			for (var i = 0; i < clist.length; i++) {
				var cell = clist[i];
				g.vid = "c_solver_cross_" + cell.id;
				if (cell._travellineSolverCellState === "cross") {
					g.strokeCross(cell.bx * this.bw, cell.by * this.bh, size);
				} else {
					g.vhide();
				}
			}
		},
		drawCrossClues: function() {
			var g = this.vinc("cross_clue", "auto", true);
			var clist = this.range.crosses;
			g.lineWidth = Math.max(this.cw / 24, 1.5);

			for (var i = 0; i < clist.length; i++) {
				var cross = clist[i];
				var px = cross.bx * this.bw;
				var py = cross.by * this.bh;
				var divideType = cross.getDivideType();

				g.vid = "x_slither_bg_" + cross.id;
				if (cross.isSlither()) {
					g.fillStyle = "white";
					g.strokeStyle = this.quescolor;
					g.shapeCircle(px, py, this.cw * 0.25);
					g.vid = "x_slither_" + cross.id;
					g.fillStyle = this.quescolor;
					this.disptext("" + cross.qnum, px, py, { ratio: 0.45 });
				} else {
					g.vhide();
					g.vid = "x_slither_" + cross.id;
					g.vhide();
				}

				g.vid = "x_divide_" + cross.id;
				if (divideType > 0) {
					var colors = {
						1: "#d04a4a",
						2: "#3f8c4f",
						3: "#4d6fd0"
					};
					g.fillStyle = colors[divideType];
					g.strokeStyle = this.quescolor;
					g.shapeCircle(px, py, this.cw * 0.12);
				} else {
					g.vhide();
				}
			}
		},

		drawBorderArrows: function() {
			var g = this.vinc("border_arrow", "crispEdges", true);
			var ll = this.cw * 0.35;
			var lw = Math.max(this.cw / 36, 1);
			var lm = lw / 2;
			var blist = this.range.borders;

			for (var i = 0; i < blist.length; i++) {
				var border = blist[i];
				var dir = border.getArrow();
				var px = border.bx * this.bw;
				var py = border.by * this.bh;

				g.fillStyle = this.quescolor;
				g.vid = "b_ar_" + border.id;
				if (dir === border.UP || dir === border.DN) {
					g.fillRectCenter(px, py, lm, ll);
				} else if (dir === border.LT || dir === border.RT) {
					g.fillRectCenter(px, py, ll, lm);
				} else {
					g.vhide();
				}

				g.vid = "b_tipa_" + border.id;
				if (dir === border.UP || dir === border.LT) {
					g.beginPath();
					if (dir === border.UP) {
						g.setOffsetLinePath(
							px,
							py,
							0,
							-ll,
							-ll / 2,
							-ll * 0.4,
							ll / 2,
							-ll * 0.4,
							true
						);
					} else {
						g.setOffsetLinePath(
							px,
							py,
							-ll,
							0,
							-ll * 0.4,
							-ll / 2,
							-ll * 0.4,
							ll / 2,
							true
						);
					}
					g.fill();
				} else {
					g.vhide();
				}

				g.vid = "b_tipb_" + border.id;
				if (dir === border.DN || dir === border.RT) {
					g.beginPath();
					if (dir === border.DN) {
						g.setOffsetLinePath(
							px,
							py,
							0,
							ll,
							-ll / 2,
							ll * 0.4,
							ll / 2,
							ll * 0.4,
							true
						);
					} else {
						g.setOffsetLinePath(
							px,
							py,
							ll,
							0,
							ll * 0.4,
							-ll / 2,
							ll * 0.4,
							ll / 2,
							true
						);
					}
					g.fill();
				} else {
					g.vhide();
				}
			}
		},
		drawTravelLineBoundaryArrows: function() {
			var g = this.vinc("travelline_boundary_arrow", "crispEdges", true);
			var ll = this.cw * 0.3;
			var lw = Math.max(this.cw / 42, 1);
			var blist = this.range.borders;

			for (var i = 0; i < blist.length; i++) {
				var border = blist[i];
				var dir = border.getTravelLineBoundaryArrow();
				var px = border.bx * this.bw;
				var py = border.by * this.bh;
				g.fillStyle = this.quescolor;

				g.vid = "b_tl_ar_" + border.id;
				if (dir === border.UP || dir === border.DN) {
					g.fillRectCenter(px, py, lw, ll);
				} else if (dir === border.LT || dir === border.RT) {
					g.fillRectCenter(px, py, ll, lw);
				} else {
					g.vhide();
				}

				g.vid = "b_tl_tipa_" + border.id;
				if (dir === border.UP || dir === border.LT) {
					g.beginPath();
					if (dir === border.UP) {
						g.setOffsetLinePath(
							px,
							py,
							0,
							-ll,
							-ll / 2,
							-ll * 0.4,
							ll / 2,
							-ll * 0.4,
							true
						);
					} else {
						g.setOffsetLinePath(
							px,
							py,
							-ll,
							0,
							-ll * 0.4,
							-ll / 2,
							-ll * 0.4,
							ll / 2,
							true
						);
					}
					g.fill();
				} else {
					g.vhide();
				}

				g.vid = "b_tl_tipb_" + border.id;
				if (dir === border.DN || dir === border.RT) {
					g.beginPath();
					if (dir === border.DN) {
						g.setOffsetLinePath(
							px,
							py,
							0,
							ll,
							-ll / 2,
							ll * 0.4,
							ll / 2,
							ll * 0.4,
							true
						);
					} else {
						g.setOffsetLinePath(
							px,
							py,
							ll,
							0,
							ll * 0.4,
							-ll / 2,
							ll * 0.4,
							ll / 2,
							true
						);
					}
					g.fill();
				} else {
					g.vhide();
				}
			}
		},

		drawInOut: function() {
			var g = this.vinc("inout", "auto");
			var bd = this.board;
			var border;
			var dir;
			var px;
			var py;
			var ll = this.cw * 0.26;
			var lm = Math.max(this.cw / 40, 1);

			g.vid = "string_in";
			border = bd.arrowin.getb();
			if (bd.arrowin.oncell()) {
				var inCell = bd.arrowin.getc();
				px = bd.arrowin.bx * this.bw;
				py = bd.arrowin.by * this.bh;
				dir = bd.arrowin.getdir();
				g.fillStyle =
					(inCell.error || inCell.qinfo) === 1 ? this.errcolor1 : this.quescolor;
				this.drawCellEndpointArrow(g, "in", px, py, dir, ll, lm);
				var inLabel = this.getCellEndpointLabelPosition(px, py, dir);
				g.vid = "string_in";
				this.disptext("IN", inLabel.x, inLabel.y, { ratio: 0.42, width: [] });
			} else if (!border.inside && border.id < bd.border.length) {
				g.vid = "in_cell_arrow_shaft";
				g.vhide();
				g.vid = "in_cell_arrow_tip";
				g.vhide();
				var bx = border.bx;
				var by = border.by;
				px = bx * this.bw;
				py = by * this.bh;
				if (by === bd.minby + 2) {
					py -= 1.2 * this.bh;
				} else if (by === bd.maxby - 2) {
					py += 1.2 * this.bh;
				} else if (bx === bd.minbx + 2) {
					px -= this.bw;
					py -= 0.6 * this.bh;
				} else if (bx === bd.maxbx - 2) {
					px += this.bw;
					py -= 0.6 * this.bh;
				}
				g.fillStyle = border.error === 4 ? this.errcolor1 : this.quescolor;
				g.vid = "string_in";
				this.disptext("IN", px, py, { ratio: 0.55, width: [] });
			} else {
				g.vid = "in_cell_arrow_shaft";
				g.vhide();
				g.vid = "in_cell_arrow_tip";
				g.vhide();
				g.vid = "string_in";
				g.vhide();
			}

			g.vid = "string_out";
			border = bd.arrowout.getb();
			if (bd.arrowout.oncell()) {
				var outCell = bd.arrowout.getc();
				px = bd.arrowout.bx * this.bw;
				py = bd.arrowout.by * this.bh;
				dir = bd.arrowout.getdir();
				g.fillStyle =
					(outCell.error || outCell.qinfo) === 1 ? this.errcolor1 : this.quescolor;
				this.drawCellEndpointArrow(g, "out", px, py, dir, ll, lm);
				var outLabel = this.getCellEndpointLabelPosition(px, py, dir);
				g.vid = "string_out";
				this.disptext("OUT", outLabel.x, outLabel.y, {
					ratio: 0.42,
					width: []
				});
			} else if (!border.inside && border.id < bd.border.length) {
				g.vid = "out_cell_arrow_shaft";
				g.vhide();
				g.vid = "out_cell_arrow_tip";
				g.vhide();
				var bx2 = border.bx;
				var by2 = border.by;
				var px2 = bx2 * this.bw;
				var py2 = by2 * this.bh;
				if (by2 === bd.minby + 2) {
					py2 -= 1.2 * this.bh;
				} else if (by2 === bd.maxby - 2) {
					py2 += 1.2 * this.bh;
				} else if (bx2 === bd.minbx + 2) {
					px2 -= 1.4 * this.bw;
					py2 -= 0.6 * this.bh;
				} else if (bx2 === bd.maxbx - 2) {
					px2 += 1.4 * this.bw;
					py2 -= 0.6 * this.bh;
				}
				g.fillStyle = border.error === 4 ? this.errcolor1 : this.quescolor;
				g.vid = "string_out";
				this.disptext("OUT", px2, py2, { ratio: 0.55, width: [] });
			} else {
				g.vid = "out_cell_arrow_shaft";
				g.vhide();
				g.vid = "out_cell_arrow_tip";
				g.vhide();
				g.vid = "string_out";
				g.vhide();
			}
		},
		getCellEndpointArrowLayout: function(px, py, dir, ll, key) {
			var dirs = this.board.emptycell;
			if (key === "out") {
				dir = this.getOppositeTravelDir(dir);
				var edge = this.cw * 0.5;
				var outside = Math.min(
					Math.max(ll * 1.6, this.cw * 0.46),
					this.cw * 0.58
				);
				switch (dir) {
					case dirs.UP:
						return {
							sx: px,
							sy: py - outside,
							ex: px,
							ey: py - edge
						};
					case dirs.DN:
						return {
							sx: px,
							sy: py + outside,
							ex: px,
							ey: py + edge
						};
					case dirs.LT:
						return {
							sx: px - outside,
							sy: py,
							ex: px - edge,
							ey: py
						};
					case dirs.RT:
						return {
							sx: px + outside,
							sy: py,
							ex: px + edge,
							ey: py
						};
				}
			}
			var reach = Math.min(Math.max(ll * 1.6, this.cw * 0.4), this.cw * 0.44);
			var tail = ll * 0.25;
			var sx = px;
			var sy = py;
			var ex = px;
			var ey = py;
			switch (dir) {
				case dirs.UP:
					sy += tail;
					ey -= reach;
					break;
				case dirs.DN:
					sy -= tail;
					ey += reach;
					break;
				case dirs.LT:
					sx += tail;
					ex -= reach;
					break;
				case dirs.RT:
					sx -= tail;
					ex += reach;
					break;
			}
			return {
				sx: sx,
				sy: sy,
				ex: ex,
				ey: ey
			};
		},
		getCellEndpointLabelPosition: function(px, py, dir) {
			var dirs = this.board.emptycell;
			var offset = this.cw * 0.28;
			switch (dir) {
				case dirs.UP:
					return { x: px, y: py + offset };
				case dirs.DN:
					return { x: px, y: py - offset };
				case dirs.LT:
					return { x: px + offset, y: py };
				case dirs.RT:
					return { x: px - offset, y: py };
			}
			return { x: px, y: py - offset };
		},
		getOppositeTravelDir: function(dir) {
			var dirs = this.board.emptycell;
			switch (dir) {
				case dirs.UP:
					return dirs.DN;
				case dirs.DN:
					return dirs.UP;
				case dirs.LT:
					return dirs.RT;
				case dirs.RT:
					return dirs.LT;
			}
			return dir;
		},
		getCellEndpointArrowDir: function(key, dir) {
			return dir;
		},
		drawCellEndpointArrow: function(g, key, px, py, dir, ll, lm) {
			var dirs = this.board.emptycell;
			var arrowDir = this.getCellEndpointArrowDir(key, dir);
			var layout = this.getCellEndpointArrowLayout(px, py, dir, ll, key);
			var shaftPx = (layout.sx + layout.ex) / 2;
			var shaftPy = (layout.sy + layout.ey) / 2;
			var shaftLength = Math.max(
				Math.abs(layout.ex - layout.sx),
				Math.abs(layout.ey - layout.sy)
			);

			g.vid = key + "_cell_arrow_shaft";
			if (arrowDir === dirs.UP || arrowDir === dirs.DN) {
				g.fillRectCenter(shaftPx, shaftPy, lm, shaftLength);
			} else if (arrowDir === dirs.LT || arrowDir === dirs.RT) {
				g.fillRectCenter(shaftPx, shaftPy, shaftLength, lm);
			} else {
				g.vhide();
			}
			g.vid = key + "_cell_arrow_tip";
			if (arrowDir === dirs.UP) {
				g.beginPath();
				g.setOffsetLinePath(
					layout.ex,
					layout.ey,
					0,
					-ll,
					-ll / 2,
					-ll * 0.4,
					ll / 2,
					-ll * 0.4,
					true
				);
				g.fill();
			} else if (arrowDir === dirs.DN) {
				g.beginPath();
				g.setOffsetLinePath(
					layout.ex,
					layout.ey,
					0,
					ll,
					-ll / 2,
					ll * 0.4,
					ll / 2,
					ll * 0.4,
					true
				);
				g.fill();
			} else if (arrowDir === dirs.LT) {
				g.beginPath();
				g.setOffsetLinePath(
					layout.ex,
					layout.ey,
					-ll,
					0,
					-ll * 0.4,
					-ll / 2,
					-ll * 0.4,
					ll / 2,
					true
				);
				g.fill();
			} else if (arrowDir === dirs.RT) {
				g.beginPath();
				g.setOffsetLinePath(
					layout.ex,
					layout.ey,
					ll,
					0,
					ll * 0.4,
					-ll / 2,
					ll * 0.4,
					ll / 2,
					true
				);
				g.fill();
			} else {
				g.vhide();
			}
		},

		repaintParts: function(blist) {
			this.range.borders = blist;
			this.drawBorderArrows();
			this.drawTravelLineBoundaryArrows();
		}
	},

	Encode: {
		encodePzpr: function() {
			this.outbstr = TL_URL.encode(this.board);
		},
		decodePzpr: function() {
			if (this.outbstr.charAt(0) === "Z") {
				TL_URL.decode(this.board, this.outbstr.substr(1));
				this.outbstr = "";
			} else {
				// Older URLs have a border bitmap, number16 clues and optional
				// slash-separated extras before the two endpoints.
				this.decodeBorder();
				this.decodeNumber16();
				this.decodeRequiredBorderExtras();
				this.decodeCrossExtras();
				this.decodeDirectedCellExtras();
				this.decodeFloorCellExtras();
				this.decodeBoundaryArrowExtras();
				this.decodeInOut();
			}
			this.board.normalizeLegacyFloorClues();
		},
		decodeRequiredBorderExtras: function() {
			var barray = this.outbstr.split("/");
			if (barray.length <= 3) {
				return;
			}
			var seg = barray[1] || "-";
			var bd = this.board;
			if (seg !== "-") {
				var items = seg.split("+");
				for (var i = 0; i < items.length; i++) {
					if (!items[i]) {
						continue;
					}
					var parts = items[i].split(".");
					var id = parseInt(parts[0], 36);
					if (!bd.border[id] || !bd.border[id].inside) {
						continue;
					}
					if (parts[1] === "r") {
						bd.border[id].ques = TL_BORDER_CLUES.REQUIRED;
					} else if (parts[1] === "b") {
						bd.border[id].ques = TL_BORDER_CLUES.BLOCK;
					}
				}
			}
			this.outbstr = "/" + barray.slice(2).join("/");
		},
		decodeCrossExtras: function() {
			var barray = this.outbstr.split("/");
			if (barray.length <= 3) {
				return;
			}
			var seg = barray[1] || "-";
			var bd = this.board;
			if (seg !== "-") {
				var items = seg.split("+");
				for (var i = 0; i < items.length; i++) {
					if (!items[i]) {
						continue;
					}
					var parts = items[i].split(".");
					var id = parseInt(parts[0], 36);
					if (!bd.cross[id]) {
						continue;
					}
					var code = parts[1];
					if (code === "a") {
						bd.cross[id].qnum = 11;
					} else if (code === "b") {
						bd.cross[id].qnum = 12;
					} else if (code === "c") {
						bd.cross[id].qnum = 13;
					} else {
						bd.cross[id].qnum = parseInt(code, 10);
					}
				}
			}
			this.outbstr = "/" + barray.slice(2).join("/");
		},
		decodeDirectedCellExtras: function() {
			var barray = this.outbstr.split("/");
			if (barray.length <= 3) {
				return;
			}
			var seg = barray[1] || "-";
			var bd = this.board;
			if (seg !== "-") {
				var items = seg.split("+");
				for (var i = 0; i < items.length; i++) {
					if (!items[i]) {
						continue;
					}
					var parts = items[i].split(".");
					var id = parseInt(parts[0], 36);
					var cell = bd.cell[id];
					if (!cell) {
						continue;
					}
					if (parts[1] === "o") {
						cell.qnum = 16;
						cell.qdir = 0;
						cell.qnum2 = parseInt(parts[2], 36);
					} else {
						cell.qnum = parts[1] === "y" ? 14 : 15;
						cell.qdir = parseInt(parts[2], 10);
						cell.qnum2 = parseInt(parts[3], 36);
					}
				}
			}
			this.outbstr = "/" + barray.slice(2).join("/");
		},
		decodeFloorCellExtras: function() {
			var barray = this.outbstr.split("/");
			if (barray.length <= 3) {
				return;
			}
			var seg = barray[1] || "-";
			var bd = this.board;
			if (seg !== "-") {
				var items = seg.split("+");
				for (var i = 0; i < items.length; i++) {
					if (!items[i]) {
						continue;
					}
					var parts = items[i].split(".");
					var id = parseInt(parts[0], 36);
					var cell = bd.cell[id];
					if (!cell || parts[1] !== "f") {
						continue;
					}
					cell.ques = parseInt(parts[2], 36) || 0;
				}
			}
			this.outbstr = "/" + barray.slice(2).join("/");
		},
		decodeBoundaryArrowExtras: function() {
			var barray = this.outbstr.split("/");
			if (barray.length <= 3) {
				return;
			}
			var seg = barray[1] || "-";
			if (seg.substr(0, 2) !== "ba") {
				return;
			}
			var bd = this.board;
			var items = seg.substr(2);
			if (items) {
				items = items.split("+");
				for (var i = 0; i < items.length; i++) {
					if (!items[i]) {
						continue;
					}
					var parts = items[i].split(".");
					var id = parseInt(parts[0], 36);
					var dir = parseInt(parts[1], 10);
					if (
						bd.border[id] &&
						dir >= bd.border[id].UP &&
						dir <= bd.border[id].RT
					) {
						bd.border[id].qnum = dir;
					}
				}
			}
			this.outbstr = "/" + barray.slice(2).join("/");
		},
		decodeInOut: function() {
			var barray = this.outbstr.split("/");
			var bd = this.board;
			var idoffset = 2 * bd.cols * bd.rows - bd.cols - bd.rows;
			this.decodeEndpointState(bd.arrowin, barray[1], idoffset);
			this.decodeEndpointState(bd.arrowout, barray[2], idoffset);

			this.outbstr = "";
		},
		decodeEndpointState: function(address, token, idoffset) {
			token = token || "0";
			if (token.charAt(0) === "c") {
				var parts = token.substr(1).split(".");
				var cell = this.board.cell[parseInt(parts[0], 36)];
				if (cell) {
					address.set(cell, parseInt(parts[1], 10) || cell.RT);
				}
				return;
			}
			address.setid((+token || 0) + idoffset);
		}
	},
	FileIO: {
		decodeData: function() {
			this.decodeInOut();
			this.decodeBorder(function(border, ca) {
				var parts = ca.split(",");
				if (parts[0] === "4") {
					border.qnum = +parts[1];
				} else if (ca === "1") {
					border.ques = TL_BORDER_CLUES.COUNTRY;
				} else if (ca === "2") {
					border.ques = TL_BORDER_CLUES.REQUIRED;
				} else if (ca === "3") {
					border.ques = TL_BORDER_CLUES.BLOCK;
				}
			});
			this.decodeCell(function(cell, ca) {
				if (ca === ".") {
					return;
				}
				var parts = ca.split(",");
				if (parts[0] === "Y") {
					cell.qnum = 14;
					cell.qdir = +parts[1];
					cell.qnum2 = +parts[2];
					cell.ques = parts[3] ? +parts[3] : 0;
					cell.qsub = parts[4] ? +parts[4] : 0;
				} else if (parts[0] === "C") {
					cell.qnum = 15;
					cell.qdir = +parts[1];
					cell.qnum2 = +parts[2];
					cell.ques = parts[3] ? +parts[3] : 0;
					cell.qsub = parts[4] ? +parts[4] : 0;
				} else if (parts[0] === "O") {
					cell.qnum = 16;
					cell.qdir = 0;
					cell.qnum2 = +parts[1];
					cell.ques = parts[2] ? +parts[2] : 0;
					cell.qsub = parts[3] ? +parts[3] : 0;
				} else if (parts[0] === "F") {
					cell.qnum = -1;
					cell.qdir = 0;
					cell.qnum2 = -1;
					cell.ques = +parts[1];
					cell.qsub = parts[2] ? +parts[2] : 0;
				} else {
					cell.qnum = +parts[0];
					cell.ques = parts[1] ? +parts[1] : 0;
					cell.qsub = parts[2] ? +parts[2] : 0;
				}
			});
			this.decodeCross(function(cross, ca) {
				if (ca !== ".") {
					cross.qnum = +ca;
				}
			});
			this.board.normalizeLegacyFloorClues();
			this.decodeBorderArrowAns();
		},
		encodeData: function() {
			this.filever = 1;
			this.encodeInOut();
			this.encodeBorder(function(border) {
				if (border.isTravelLineBoundaryArrow()) {
					return "4," + border.qnum + " ";
				}
				if (border.ques === TL_BORDER_CLUES.COUNTRY) {
					return "1 ";
				}
				if (border.ques === TL_BORDER_CLUES.REQUIRED) {
					return "2 ";
				}
				if (border.ques === TL_BORDER_CLUES.BLOCK) {
					return "3 ";
				}
				return "0 ";
			});
			this.encodeCell(function(cell) {
				if (cell.qnum === 14) {
					return (
						"Y," +
						cell.qdir +
						"," +
						Math.max(cell.qnum2, 0) +
						"," +
						(cell.ques || 0) +
						"," +
						(cell.qsub || 0) +
						" "
					);
				}
				if (cell.qnum === 15) {
					return (
						"C," +
						cell.qdir +
						"," +
						Math.max(cell.qnum2, 0) +
						"," +
						(cell.ques || 0) +
						"," +
						(cell.qsub || 0) +
						" "
					);
				}
				if (cell.qnum === 16) {
					return (
						"O," +
						Math.max(cell.qnum2, 0) +
						"," +
						(cell.ques || 0) +
						"," +
						(cell.qsub || 0) +
						" "
					);
				}
				if (cell.qnum >= 0) {
					return cell.qnum + "," + (cell.ques || 0) + "," + (cell.qsub || 0) + " ";
				}
				return cell.ques || cell.qsub ? "F," + (cell.ques || 0) + "," + (cell.qsub || 0) + " " : ". ";
			});
			this.encodeCross(function(cross) {
				return cross.qnum !== -1 ? cross.qnum + " " : ". ";
			});
			this.encodeBorderArrowAns();
		},
		decodeInOut: function() {
			var bd = this.board;
			this.decodeEndpointState(bd.arrowin, this.readLine());
			this.decodeEndpointState(bd.arrowout, this.readLine());
		},
		encodeInOut: function() {
			var bd = this.board;
			this.writeLine(this.encodeEndpointState(bd.arrowin));
			this.writeLine(this.encodeEndpointState(bd.arrowout));
		},
		decodeEndpointState: function(address, line) {
			line = line || "0";
			if (line.charAt(0) === "C") {
				var parts = line.substr(2).split(",");
				var cell = this.board.cell[+parts[0]];
				if (cell) {
					address.set(cell, +parts[1] || cell.RT);
				}
				return;
			}
			address.setid(+line);
		},
		encodeEndpointState: function(address) {
			if (address.oncell()) {
				return "C:" + address.getc().id + "," + address.getdir();
			}
			return "" + address.getid();
		}
	},

	AnsCheck: {
		checklist: [
			"checkBranchLine",
			"checkCrossLine",
			"checkStartGoalDegree",
			"checkNoDeadendExceptSG",
			"checkOneLine",
			"checkTravelPath",
			"checkSlitherClues",
			"checkDivideRegions",
			"checkYajilinClues",
			"checkCwClues",
			"checkOrderClues",
			"checkNoLineOnBar",
				"checkIceStraight",
				"checkClockwiseFloors",
				"checkDotWhite",
					"checkDotBlack",
					"checkWhitePearl",
					"checkBlackPearl",
					"checkNoTouchTiles",
					"checkNoAdjTiles",
					"checkSloopCoverage",
					"checkRequiredLine",
					"checkCountryBorders",
					"checkBoundaryArrows"
		],

		checkStartGoalDegree: function() {
			var board = this.board;
			var start = board.arrowin.getb();
			var goal = board.arrowout.getb();
			var startCell = board.getStartCell();
			var goalCell = board.getGoalCell();
			if (
				(board.arrowin.oncell() && startCell.lcnt !== 1) ||
				(board.arrowin.onborder() && !start.isLine())
			) {
				this.failcode.add("tlNoStartLine");
				if (!this.checkOnly) {
					if (board.arrowin.oncell()) {
						startCell.seterr(1);
					} else {
						start.seterr(4);
					}
				}
				return;
			}
			if (
				(board.arrowout.oncell() && goalCell.lcnt !== 1) ||
				(board.arrowout.onborder() && !goal.isLine())
			) {
				this.failcode.add("tlNoGoalLine");
				if (!this.checkOnly) {
					if (board.arrowout.oncell()) {
						goalCell.seterr(1);
					} else {
						goal.seterr(4);
					}
				}
			}
		},

		checkNoDeadendExceptSG: function() {
			var startCell = this.board.arrowin.oncell() ? this.board.getStartCell() : null;
			var goalCell = this.board.arrowout.oncell() ? this.board.getGoalCell() : null;
			this.checkAllCell(function(cell) {
				return cell.lcnt === 1 && cell !== startCell && cell !== goalCell;
			}, "lnDeadEnd");
		},
		checkCrossLine: function() {
			this.checkAllCell(function(cell) {
				return cell.lcnt === 4 && !cell.isIce() && !cell.isCwFloor();
			}, "lnCross");
		},

		checkTravelPath: function() {
			var info = this.getTraceInfo();
			var goalCell = this.board.getGoalCell();
			var reachedGoal = this.board.arrowout.oncell()
				? info.lastcell === goalCell
				: info.lastborder === this.board.arrowout.getb();
			if (
				!reachedGoal ||
				info.blist.length !== info.totalLineCount
			) {
				this.failcode.add("tlBadRoute");
				if (!this.checkOnly) {
					this.board.border.setnoerr();
					info.blist.seterr(1);
				}
			}
		},
		checkSlitherClues: function() {
			var bd = this.board;
			for (var i = 0; i < bd.cross.length; i++) {
				var cross = bd.cross[i];
				if (!cross.isSlither()) {
					continue;
				}
				var count = 0;
				if (cross.relbd(-1, 0).isLine()) {
					count++;
				}
				if (cross.relbd(1, 0).isLine()) {
					count++;
				}
				if (cross.relbd(0, -1).isLine()) {
					count++;
				}
				if (cross.relbd(0, 1).isLine()) {
					count++;
				}
				if (count !== cross.qnum) {
					this.failcode.add("tlSlither");
					if (!this.checkOnly) {
						cross.seterr(1);
					}
					return;
				}
			}
		},
		checkDivideRegions: function() {
			var bd = this.board;
			var visited = {};
			for (var i = 0; i < bd.cross.length; i++) {
				var start = bd.cross[i];
				if (start.isnull || visited[start.id]) {
					continue;
				}
				var queue = [start];
				var region = [];
				var types = {};
				var typeCount = 0;
				visited[start.id] = true;

				var head = 0;
				while (head < queue.length) {
					var cross = queue[head++];
					region.push(cross);
					var divideType = cross.getDivideType();
					if (divideType > 0 && !types[divideType]) {
						types[divideType] = true;
						typeCount++;
					}
					this.addDivideRegionNeighbor(
						queue,
						visited,
						cross.relcross(-2, 0),
						cross.relbd(-1, 0)
					);
					this.addDivideRegionNeighbor(
						queue,
						visited,
						cross.relcross(2, 0),
						cross.relbd(1, 0)
					);
					this.addDivideRegionNeighbor(
						queue,
						visited,
						cross.relcross(0, -2),
						cross.relbd(0, -1)
					);
					this.addDivideRegionNeighbor(
						queue,
						visited,
						cross.relcross(0, 2),
						cross.relbd(0, 1)
					);
				}

				if (typeCount >= 2) {
					this.failcode.add("tlDivide");
					if (!this.checkOnly) {
						for (var r = 0; r < region.length; r++) {
							if (region[r].getDivideType() > 0) {
								region[r].seterr(1);
							}
						}
					}
					return;
				}
			}
		},
		addDivideRegionNeighbor: function(queue, visited, cross, border) {
			if (
				cross.isnull ||
				border.isnull ||
				border.isDivideSeparator() ||
				visited[cross.id]
			) {
				return;
			}
			visited[cross.id] = true;
			queue.push(cross);
		},
		checkYajilinClues: function() {
			var bd = this.board;
			for (var i = 0; i < bd.cell.length; i++) {
				var cell = bd.cell[i];
				if (!cell.isYajilin()) {
					continue;
				}
				var count = 0;
				var pos = cell.getaddr();
				while (true) {
					pos = pos.movedir(cell.qdir, 2);
					var next = pos.getc();
					if (next.isnull) {
						break;
					}
					if (!next.isBar() && next.lcnt === 0) {
						count++;
					}
				}
				if (count !== Math.max(cell.qnum2, 0)) {
					this.failcode.add("tlYajilin");
					if (!this.checkOnly) {
						cell.seterr(1);
					}
					return;
				}
			}
		},
		checkCwClues: function() {
			var bd = this.board;
			for (var i = 0; i < bd.cell.length; i++) {
				var cell = bd.cell[i];
				if (!cell.isCw()) {
					continue;
				}
				var count = 0;
				var pos = cell.getaddr();
				while (true) {
					var border = pos.reldirbd(cell.qdir, 1);
					if (border.isnull || !border.inside) {
						break;
					}
					if (border.isLine()) {
						count++;
					}
					pos = pos.movedir(cell.qdir, 2);
					if (pos.getc().isnull) {
						break;
					}
				}
				if (count !== Math.max(cell.qnum2, 0)) {
					this.failcode.add("tlCw");
					if (!this.checkOnly) {
						cell.seterr(1);
					}
					return;
				}
			}
		},
		checkOrderClues: function() {
			var bd = this.board;
			var required = {};
			var requiredCount = 0;
			for (var i = 0; i < bd.cell.length; i++) {
				var orderCell = bd.cell[i];
				if (orderCell.isOrder()) {
					required[orderCell.qnum2] = orderCell;
					requiredCount++;
				}
			}
			if (!requiredCount) {
				return;
			}

			var startBorder = bd.arrowin.getb();
			var prevBorder = bd.arrowin.onborder() ? startBorder : null;
			var cell = bd.getStartCell();
			var goalOnCell = bd.arrowout.oncell();
			var seen = {};
			var seenCount = 0;
			var last = -1;

			while (!cell.isnull && cell.lcnt > 0) {
				if (cell.isOrder()) {
					if (seen[cell.qnum2]) {
						this.failcode.add("tlOrder");
						if (!this.checkOnly) {
							cell.seterr(1);
						}
						return;
					}
					if (cell.qnum2 <= last) {
						this.failcode.add("tlOrder");
						if (!this.checkOnly) {
							cell.seterr(1);
						}
						return;
					}
					seen[cell.qnum2] = true;
					seenCount++;
					last = cell.qnum2;
				}

				var nextborder = this.getExitBorder(prevBorder, cell);
				if (!nextborder || (!goalOnCell && !nextborder.inside)) {
					break;
				}
				cell =
					nextborder.sidecell[0] === cell
						? nextborder.sidecell[1]
						: nextborder.sidecell[0];
				prevBorder = nextborder;
			}

			if (cell.isOrder()) {
				if (seen[cell.qnum2] || cell.qnum2 <= last) {
					this.failcode.add("tlOrder");
					if (!this.checkOnly) {
						cell.seterr(1);
					}
					return;
				}
				seen[cell.qnum2] = true;
				seenCount++;
			}

			if (seenCount !== requiredCount) {
				this.failcode.add("tlOrder");
				if (!this.checkOnly) {
					for (var key in required) {
						if (!seen[key]) {
							required[key].seterr(1);
						}
					}
				}
			}
		},

		getTraceInfo: function() {
			var board = this.board;
			var startBorder = board.arrowin.getb();
			var goalBorder = board.arrowout.getb();
			var goalOnCell = board.arrowout.oncell();
			var goalOnBorder = board.arrowout.onborder();
			var goalCell = goalOnCell ? board.getGoalCell() : board.emptycell;
			var prevBorder = board.arrowin.onborder() ? startBorder : null;
			var cell = board.getStartCell();
			var blist = new this.klass.BorderList();
			var lastborder = board.emptyborder;
			var lastcell = board.emptycell;
			var visitedBorders = {};
			var totalLineCount = 0;
			for (var i = 0; i < board.border.length; i++) {
				if (board.border[i].isLine()) {
					totalLineCount++;
				}
			}
			if (board.arrowin.onborder()) {
				blist.add(startBorder);
				visitedBorders[startBorder.id] = true;
				lastborder = startBorder;
			}

			while (!cell.isnull && cell.lcnt > 0) {
				lastcell = cell;
				var nextborder = this.getExitBorder(prevBorder, cell);
				if (!nextborder) {
					break;
				}
				if (visitedBorders[nextborder.id]) {
					break;
				}
				blist.add(nextborder);
				visitedBorders[nextborder.id] = true;
				lastborder = nextborder;
				if (
					(goalOnBorder && nextborder === goalBorder) ||
					(!goalOnCell && !nextborder.inside)
				) {
					break;
				}
				cell =
					nextborder.sidecell[0] === cell
						? nextborder.sidecell[1]
						: nextborder.sidecell[0];
				prevBorder = nextborder;
				if (
					cell.isnull ||
					((cell.lcnt !== 2 && cell.lcnt !== 4) &&
						!(goalOnCell && cell === goalCell && cell.lcnt === 1))
				) {
					break;
				}
			}

			return {
				lastcell: lastcell,
				lastborder: lastborder,
				blist: blist,
				totalLineCount: totalLineCount
			};
		},

		getExitBorder: function(prevBorder, cell) {
			var adb = cell.adjborder;
			if (prevBorder === null) {
				if (adb.top.isLine()) {
					return adb.top;
				}
				if (adb.bottom.isLine()) {
					return adb.bottom;
				}
				if (adb.left.isLine()) {
					return adb.left;
				}
				if (adb.right.isLine()) {
					return adb.right;
				}
				return null;
			}
			if (cell.lcnt === 4) {
				if (prevBorder === adb.top) {
					return adb.bottom.isLine() ? adb.bottom : null;
				}
				if (prevBorder === adb.bottom) {
					return adb.top.isLine() ? adb.top : null;
				}
				if (prevBorder === adb.left) {
					return adb.right.isLine() ? adb.right : null;
				}
				if (prevBorder === adb.right) {
					return adb.left.isLine() ? adb.left : null;
				}
				return null;
			}
			if (adb.top !== prevBorder && adb.top.isLine()) {
				return adb.top;
			}
			if (adb.bottom !== prevBorder && adb.bottom.isLine()) {
				return adb.bottom;
			}
			if (adb.left !== prevBorder && adb.left.isLine()) {
				return adb.left;
			}
			if (adb.right !== prevBorder && adb.right.isLine()) {
				return adb.right;
			}
			return null;
		},
		getTravelNeighborByBorder: function(border, cell) {
			if (!border || border.isnull || !cell || cell.isnull) {
				return null;
			}
			if (!border.inside) {
				return this.getOutsideNeighborAcrossBorder(border, cell);
			}
			if (border.sidecell[0] === cell) {
				return border.sidecell[1];
			}
			if (border.sidecell[1] === cell) {
				return border.sidecell[0];
			}
			return null;
		},
		getOutsideNeighborAcrossBorder: function(border, cell) {
			if (!border || border.isnull || border.inside || !cell || cell.isnull) {
				return null;
			}
			if (border.bx === cell.bx && Math.abs(border.by - cell.by) === 1) {
				return this.getVirtualNeighbor(cell, border.by < cell.by ? cell.UP : cell.DN);
			}
			if (border.by === cell.by && Math.abs(border.bx - cell.bx) === 1) {
				return this.getVirtualNeighbor(cell, border.bx < cell.bx ? cell.LT : cell.RT);
			}
			return null;
		},
		getVirtualNeighbor: function(cell, dir) {
			if (!cell || cell.isnull) {
				return null;
			}
			switch (dir) {
				case cell.UP:
					return { bx: cell.bx, by: cell.by - 2, isnull: false };
				case cell.DN:
					return { bx: cell.bx, by: cell.by + 2, isnull: false };
				case cell.LT:
					return { bx: cell.bx - 2, by: cell.by, isnull: false };
				case cell.RT:
					return { bx: cell.bx + 2, by: cell.by, isnull: false };
			}
			return null;
		},
		getOppositeTravelDir: function(dir) {
			var pos = this.board.emptycell;
			switch (dir) {
				case pos.UP:
					return pos.DN;
				case pos.DN:
					return pos.UP;
				case pos.LT:
					return pos.RT;
				case pos.RT:
					return pos.LT;
			}
			return pos.NDIR;
		},
		getEndpointOutsideNeighbor: function(address, type) {
			if (!address || !address.oncell || !address.oncell()) {
				return null;
			}
			var cell = address.getc();
			var dir = address.getdir();
			if (type === "in") {
				dir = this.getOppositeTravelDir(dir);
			}
			return this.getVirtualNeighbor(cell, dir);
		},
		getTravelPreviousNeighbor: function(prevBorder, cell, startCell, arrowin) {
			if (prevBorder !== null) {
				return this.getTravelNeighborByBorder(prevBorder, cell);
			}
			if (cell === startCell) {
				return this.getEndpointOutsideNeighbor(arrowin, "in");
			}
			return null;
		},
		getTravelNextNeighbor: function(nextBorder, cell, goalCell, arrowout) {
			if (nextBorder) {
				return this.getTravelNeighborByBorder(nextBorder, cell);
			}
			if (cell === goalCell) {
				return this.getEndpointOutsideNeighbor(arrowout, "out");
			}
			return null;
		},
		hasTravelNeighbors: function(prevObj, nextObj) {
			return !!(prevObj && !prevObj.isnull && nextObj && !nextObj.isnull);
		},
		isTravelStraightBetween: function(cell, prevObj, nextObj) {
			var dx1 = cell.bx - prevObj.bx;
			var dy1 = cell.by - prevObj.by;
			var dx2 = nextObj.bx - cell.bx;
			var dy2 = nextObj.by - cell.by;
			return dx1 === dx2 && dy1 === dy2;
		},
		isTravelClockwiseBetween: function(cell, prevObj, nextObj) {
			var dx1 = cell.bx - prevObj.bx;
			var dy1 = cell.by - prevObj.by;
			var dx2 = nextObj.bx - cell.bx;
			var dy2 = nextObj.by - cell.by;
			return dx1 * dy2 - dy1 * dx2 > 0;
		},
		forEachTravelPass: function(callback) {
			var bd = this.board;
			var startOnCell = bd.arrowin.oncell();
			var goalOnCell = bd.arrowout.oncell();
			var prevBorder = startOnCell ? null : bd.arrowin.getb();
			var startCell = bd.getStartCell();
			var goalCell = goalOnCell ? bd.getGoalCell() : bd.emptycell;
			var cell = startCell;

			while (!cell.isnull && cell.lcnt > 0) {
				var nextborder = this.getExitBorder(prevBorder, cell);
				var prevObj = this.getTravelPreviousNeighbor(
					prevBorder,
					cell,
					startCell,
					bd.arrowin
				);
				var nextObj = this.getTravelNextNeighbor(
					nextborder,
					cell,
					goalCell,
					bd.arrowout
				);
				if (callback.call(this, cell, prevObj, nextObj)) {
					return true;
				}
				if (!nextborder || !nextborder.inside || !nextObj || nextObj.isnull) {
					break;
				}
				cell = nextObj;
				prevBorder = nextborder;
			}
			return false;
		},

		checkNoLineOnBar: function() {
			this.checkAllCell(function(cell) {
				return cell.isBar() && !cell.board.isBarEndpointCell(cell) && cell.lcnt > 0;
			}, "tlBarLine");
		},
		checkIceStraight: function() {
			this.forEachTravelPass(function(cell, prevObj, nextObj) {
				if (
					cell.isIce() &&
					cell.lcnt > 0 &&
					cell.lcnt !== 4 &&
					this.hasTravelNeighbors(prevObj, nextObj) &&
					!this.isTravelStraightBetween(cell, prevObj, nextObj)
				) {
					this.failcode.add("tlIceTurn");
					if (!this.checkOnly) {
						cell.seterr(1);
					}
					return true;
				}
				return false;
			});
		},
		checkClockwiseFloors: function() {
			this.forEachTravelPass(function(cell, prevObj, nextObj) {
				if (
					cell.isCwFloor() &&
					cell.lcnt !== 4 &&
					this.hasTravelNeighbors(prevObj, nextObj) &&
					!this.isTravelStraightBetween(cell, prevObj, nextObj) &&
					!this.isTravelClockwiseBetween(cell, prevObj, nextObj)
				) {
					this.failcode.add("tlCwFloor");
					if (!this.checkOnly) {
						cell.seterr(1);
					}
					return true;
				}
				return false;
			});
		},
		checkDotWhite: function() {
			this.checkAllCell(function(cell) {
				return cell.isDotWhite() && (cell.lcnt !== 2 || !cell.isLineStraightTravel());
			}, "tlDotWhite");
		},
		checkDotBlack: function() {
			this.checkAllCell(function(cell) {
				return cell.isDotBlack() && (cell.lcnt !== 2 || !cell.isLineCurveTravel());
			}, "tlDotBlack");
		},
		checkWhitePearl: function() {
			this.checkAllCell(function(cell) {
				if (!cell.isWhitePearl()) {
					return false;
				}
				if (cell.lcnt === 4 && (cell.isIce() || cell.isCwFloor())) {
					var verticalOk =
						cell.relcell(0, -2).isLineCurveTravel() ||
						cell.relcell(0, 2).isLineCurveTravel();
					var horizontalOk =
						cell.relcell(-2, 0).isLineCurveTravel() ||
						cell.relcell(2, 0).isLineCurveTravel();
					return !(verticalOk && horizontalOk);
				}
				if (cell.lcnt !== 2 || !cell.isLineStraightTravel()) {
					return true;
				}
				if (cell.adjborder.top.isLine() && cell.adjborder.bottom.isLine()) {
					return !(
						cell.relcell(0, -2).isLineCurveTravel() ||
						cell.relcell(0, 2).isLineCurveTravel()
					);
				}
				return !(
					cell.relcell(-2, 0).isLineCurveTravel() ||
					cell.relcell(2, 0).isLineCurveTravel()
				);
			}, "tlWhitePearl");
		},
		checkBlackPearl: function() {
			this.checkAllCell(function(cell) {
				if (!cell.isBlackPearl()) {
					return false;
				}
				if (cell.lcnt !== 2 || !cell.isLineCurveTravel()) {
					return true;
				}
				var ok1 = false;
				var ok2 = false;
				if (cell.adjborder.top.isLine()) {
					ok1 = cell.relcell(0, -2).isLineStraightTravel();
				}
				if (cell.adjborder.bottom.isLine()) {
					if (ok1) {
						ok2 = cell.relcell(0, 2).isLineStraightTravel();
					} else {
						ok1 = cell.relcell(0, 2).isLineStraightTravel();
					}
				}
				if (cell.adjborder.left.isLine()) {
					if (ok1) {
						ok2 = cell.relcell(-2, 0).isLineStraightTravel();
					} else {
						ok1 = cell.relcell(-2, 0).isLineStraightTravel();
					}
				}
				if (cell.adjborder.right.isLine()) {
					if (ok1) {
						ok2 = cell.relcell(2, 0).isLineStraightTravel();
					} else {
						ok1 = cell.relcell(2, 0).isLineStraightTravel();
					}
				}
				return !(ok1 && ok2);
			}, "tlBlackPearl");
		},
		checkNoTouchTiles: function() {
			var bd = this.board;
			for (var i = 0; i < bd.cell.length; i++) {
				var cell = bd.cell[i];
				if (!cell.isNoTouch() || cell.lcnt === 0) {
					continue;
				}
				var right = cell.relcell(2, 0);
				var down = cell.relcell(0, 2);
				if (
					!right.isnull &&
					right.isNoTouch() &&
					right.lcnt > 0 &&
					!cell.adjborder.right.isLine()
				) {
					this.failcode.add("tlNoTouch");
					if (!this.checkOnly) {
						cell.seterr(1);
						right.seterr(1);
					}
					return;
				}
				if (
					!down.isnull &&
					down.isNoTouch() &&
					down.lcnt > 0 &&
					!cell.adjborder.bottom.isLine()
				) {
					this.failcode.add("tlNoTouch");
					if (!this.checkOnly) {
						cell.seterr(1);
						down.seterr(1);
					}
					return;
				}
			}
		},
		checkNoAdjTiles: function() {
			var bd = this.board;
			for (var i = 0; i < bd.cell.length; i++) {
				var cell = bd.cell[i];
				if (!cell.isNoAdj() || cell.lcnt !== 0) {
					continue;
				}
				var right = cell.relcell(2, 0);
				var down = cell.relcell(0, 2);
				if (!right.isnull && right.isNoAdj() && right.lcnt === 0) {
					this.failcode.add("tlNoAdj");
					if (!this.checkOnly) {
						cell.seterr(1);
						right.seterr(1);
					}
					return;
				}
				if (!down.isnull && down.isNoAdj() && down.lcnt === 0) {
					this.failcode.add("tlNoAdj");
					if (!this.checkOnly) {
						cell.seterr(1);
						down.seterr(1);
					}
					return;
				}
			}
		},
		checkSloopCoverage: function() {
			this.checkAllCell(function(cell) {
				return cell.isSloop() && cell.lcnt === 0;
			}, "tlSloop");
		},
		checkRequiredLine: function() {
			var bd = this.board;
			for (var i = 0; i < bd.border.length; i++) {
				var border = bd.border[i];
				if (border.inside && border.isRequiredLine() && !border.isLine()) {
					this.failcode.add("tlReqLine");
					if (!this.checkOnly) {
						border.seterr(1);
					}
					return;
				}
			}
		},
		checkCountryBorders: function() {
			var bd = this.board;
			for (var i = 0; i < bd.border.length; i++) {
				var border = bd.border[i];
				if (!border.inside || !border.isCountryBorder()) {
					continue;
				}
				var c1 = border.sidecell[0];
				var c2 = border.sidecell[1];
				if ((c1.isnull || c1.lcnt === 0) && (c2.isnull || c2.lcnt === 0)) {
					this.failcode.add("tlCountry");
					if (!this.checkOnly) {
						border.seterr(1);
						if (!c1.isnull) {
							c1.seterr(1);
						}
						if (!c2.isnull) {
							c2.seterr(1);
						}
					}
					return;
				}
			}
		},
		getTravelBoundaryArrowCell: function(border) {
			return this.board.getEntryCellByBorder(border);
		},
		getTravelBoundaryArrowInnerBorder: function(border, cell) {
			if (!cell || cell.isnull) {
				return this.board.emptyborder;
			}
			var bd = this.board;
			if (border.by === bd.minby + 2) {
				return cell.adjborder.bottom;
			}
			if (border.by === bd.maxby - 2) {
				return cell.adjborder.top;
			}
			if (border.bx === bd.minbx + 2) {
				return cell.adjborder.right;
			}
			if (border.bx === bd.maxbx - 2) {
				return cell.adjborder.left;
			}
			return this.board.emptyborder;
		},
		isTravelBoundaryArrowInward: function(border) {
			var bd = this.board;
			var dir = border.getTravelLineBoundaryArrow();
			return (
				(border.by === bd.minby + 2 && dir === border.DN) ||
				(border.by === bd.maxby - 2 && dir === border.UP) ||
				(border.bx === bd.minbx + 2 && dir === border.RT) ||
				(border.bx === bd.maxbx - 2 && dir === border.LT)
			);
		},
		getTravelDirectionBetween: function(from, to) {
			if (!from || !to || from.isnull || to.isnull) {
				return this.board.emptycell.NDIR;
			}
			var dx = to.bx - from.bx;
			var dy = to.by - from.by;
			if (dx === 2 && dy === 0) {
				return this.board.emptycell.RT;
			}
			if (dx === -2 && dy === 0) {
				return this.board.emptycell.LT;
			}
			if (dx === 0 && dy === 2) {
				return this.board.emptycell.DN;
			}
			if (dx === 0 && dy === -2) {
				return this.board.emptycell.UP;
			}
			return this.board.emptycell.NDIR;
		},
		checkBoundaryArrows: function() {
			var bd = this.board;
			for (var i = 0; i < bd.border.length; i++) {
				var border = bd.border[i];
				if (!border.isTravelLineBoundaryArrow()) {
					continue;
				}
				var cell = this.getTravelBoundaryArrowCell(border);
				var matched = false;
				if (border.inside) {
					var cell1 = border.sidecell[0];
					var cell2 = border.sidecell[1];
					if (
						!cell1.isnull &&
						!cell2.isnull &&
						border.isLine()
					) {
						this.forEachTravelPass(function(passCell, prevObj, nextObj) {
							var target =
								passCell === cell1
									? cell2
									: passCell === cell2
										? cell1
										: null;
							if (!target || nextObj !== target) {
								return false;
							}
							matched =
								this.getTravelDirectionBetween(passCell, target) ===
								border.getTravelLineBoundaryArrow();
							return true;
						});
					}
				} else {
					var inner = this.getTravelBoundaryArrowInnerBorder(border, cell);
					if (!cell.isnull && inner.isLine()) {
						this.forEachTravelPass(function(passCell, prevObj, nextObj) {
							if (passCell !== cell) {
								return false;
							}
							if (this.isTravelBoundaryArrowInward(border)) {
								matched =
									this.getTravelDirectionBetween(passCell, nextObj) ===
									border.getTravelLineBoundaryArrow();
							} else {
								matched =
									this.getTravelDirectionBetween(prevObj, passCell) ===
									border.getTravelLineBoundaryArrow();
							}
							return true;
						});
					}
				}
				if (!matched) {
					this.failcode.add("tlBoundaryArrow");
					if (!this.checkOnly) {
						border.seterr(1);
						if (!cell.isnull) {
							cell.seterr(1);
						}
					}
					return;
				}
			}
		}
	},

	FailCode: {
		tlNoStartLine: ["入口セルから線が始まっていません。", "The path does not start from the IN cell."],
		tlNoGoalLine: ["出口セルまで線が届いていません。", "The path does not reach the OUT cell."],
		tlBadRoute: ["線が入口セルから出口セルまで一続きになっていません。", "The path does not connect the IN cell to the OUT cell."],
		tlBarLine: ["黒マスを線が通っています。", "A Bar clue cell is crossed by the path."],
		tlIceTurn: ["アイスのマスで線が曲がっています。", "The path turns on an Ice clue cell."],
		tlCwFloor: ["Clockwise floor のマスでは右折しかできません。", "A Clockwise floor cell only allows right turns."],
		tlDotWhite: ["白ダイヤのマスは直進しなければなりません。", "A white dot clue cell must be passed straight."],
		tlDotBlack: ["黒ダイヤのマスは曲がらなければなりません。", "A black dot clue cell must turn."],
		tlWhitePearl: ["白丸の条件を満たしていません。", "A white pearl condition is violated."],
		tlBlackPearl: ["黒丸の条件を満たしていません。", "A black pearl condition is violated."],
		tlNoTouch: ["Notouch のマス同士が不正に接しています。", "Touched Notouch clue cells are not directly connected."],
		tlNoAdj: ["Noadj の未訪問マスが隣接しています。", "Unvisited Noadj clue cells are adjacent."],
		tlSloop: ["Sloop のマスが未訪問です。", "A Sloop clue cell is not visited."],
		tlSlither: ["Slither の数字条件を満たしていません。", "A Slither clue count is violated."],
		tlDivide: ["同じ Divide 領域に複数タイプがあります。", "A Divide region contains multiple Divide types."],
		tlYajilin: ["Yajilin の矢印数字条件を満たしていません。", "A Yajilin clue count is violated."],
		tlCw: [
			"Castle wall の矢印数字条件を満たしていません。",
			"A Castle wall clue count is violated."
		],
		tlOrder: ["Order の文字順条件を満たしていません。", "An Order clue sequence is violated."],
		tlReqLine: ["Required line が通っていません。", "A required line edge is not used."],
		tlCountry: ["Country の境界の両側が未訪問です。", "Neither side of a Country border is visited."],
		tlBoundaryArrow: [
			"境界矢印の位置を線が正しい方向に通っていません。",
			"The path does not pass a boundary arrow in the indicated direction."
		]
	}
});
