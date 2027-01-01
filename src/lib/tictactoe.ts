// Papan TicTacToe biner (papan 9 bit per pemain), port dari lib
// aslinya. Posisi 0-8: 0 1 2 / 3 4 5 / 6 7 8.

export default class TicTacToe {
    playerX: string;
    playerO: string;
    private _currentTurn = false;
    private _x = 0;
    private _o = 0;
    turns = 0;

    constructor(playerX = 'x', playerO = 'o') {
        this.playerX = playerX;
        this.playerO = playerO;
    }

    get board(): number {
        return this._x | this._o;
    }

    get currentTurn(): string {
        return this._currentTurn ? this.playerO : this.playerX;
    }

    get enemyTurn(): string {
        return this._currentTurn ? this.playerX : this.playerO;
    }

    static check(state: number): boolean {
        for (const combo of [7, 56, 73, 84, 146, 273, 292, 448])
            if ((state & combo) === combo) return true;
        return false;
    }

    static toBinary(x = 0, y = 0): number {
        if (x < 0 || x > 2 || y < 0 || y > 2) throw new Error('invalid position');
        return 1 << (x + 3 * y);
    }

    /**
     * @param player `0` = X, `1` = O
     * - `-3` game berakhir, `-2` bukan giliran, `-1` posisi invalid,
     * - `0` posisi terisi, `1` sukses
     */
    turn(player: 0 | 1 = 0, x = 0, y?: number): number {
        if (this.board === 511) return -3;
        let pos = 0;
        if (y == null) {
            if (x < 0 || x > 8) return -1;
            pos = 1 << x;
        } else {
            if (x < 0 || x > 2 || y < 0 || y > 2) return -1;
            pos = TicTacToe.toBinary(x, y);
        }
        if ((this._currentTurn ? 1 : 0) ^ player) return -2;
        if (this.board & pos) return 0;
        if (this._currentTurn) this._o |= pos; else this._x |= pos;
        this._currentTurn = !this._currentTurn;
        this.turns++;
        return 1;
    }

    static render(boardX = 0, boardO = 0): (string | number)[] {
        const x = parseInt(boardX.toString(2), 4);
        const y = parseInt(boardO.toString(2), 4) * 2;
        return [...(x + y).toString(4).padStart(9, '0')].reverse().map((value, index) => value === '1' ? 'X' : value === '2' ? 'O' : ++index);
    }

    render(): (string | number)[] {
        return TicTacToe.render(this._x, this._o);
    }

    get winner(): string | false {
        const x = TicTacToe.check(this._x);
        const o = TicTacToe.check(this._o);
        return x ? this.playerX : o ? this.playerO : false;
    }
}
