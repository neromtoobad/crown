// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICrown} from "./interfaces/ICrown.sol";
import {IRaceSim} from "./interfaces/IRaceSim.sol";
import {IRealm} from "./interfaces/IRealm.sol";
import {FeeTaker} from "./FeeTaker.sol";

/// @title The Mumtaz Hippodrome (races from crownfall `chain/src/lib.rs`, in $CROWN)
/// @notice Pari-mutuel races between the eight houses' teams.
///  - `callRace` (anyone, once the last race is settled) opens `BET_SECS` of betting. The race 100 back is closed and
///    whatever its winners never claimed (rounding dust included) goes to the season pot.
///  - `bet` backs a team in CROWN before the off.
///  - `startRace` (anyone, after the off) draws the seed, so nobody who bet could know how it runs. A whip or a
///    settle starts it too if nobody has.
///  - `whip` (ticket holders, three a race, in the first `WHIP_SECS` after the start) costs `whipCost` CROWN, a fee
///    whose 85% goes to the season pot, and is favour for the house the whipper joined. It lands on the tick
///    `(now - start) * 10 + 1` (tenths of a second; block timestamps are whole seconds).
///  - `settle` (anyone, once the whip window has closed) runs the race in the simulator. The takeout (5% of all bets)
///    is a fee (85% to the season pot); the winners share the rest. If nobody backed the winner, the rest goes to the
///    season pot too.
///  - If the simulator reverts (or names no winner), the race is void: no takeout, and every ticket takes back its
///    bets with `claimRace`. Bets can never be stuck behind a broken simulator.
///  - `claimRace` pays a winning ticket `payout * yourBet / winnerPool`, rounded down. The rounding remainder (under
///    one wei per winning ticket) stays until the race is 100 races old, then goes to the season pot.
/// @dev The simulator is called with STATICCALL (`pure`), so it can't reenter. Each race keeps the simulator address
///      it was called with: the owner can point new races at a new simulator, but never re-run a race already called.
///      Randomness: see Realm (previous block hash + race id + caller; predictable by the sequencer, testnet only).
contract Races is FeeTaker, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for ICrown;

    uint8 public constant HOUSES = 8;
    uint64 public constant BET_SECS = 90;
    uint64 public constant WHIP_SECS = 40;
    uint8 public constant WHIPS_PER_RACE = 3;
    /// A bound on whips in one race, so `settle` has a bounded gas cost.
    uint16 public constant MAX_WHIPS = 96;
    uint32 public constant RACE_KEEP = 100;
    uint8 public constant MAX_LAPS = 3;
    uint256 public constant TAKEOUT_BPS = 500;

    IRealm public immutable realm;
    IRaceSim public sim;
    uint256 public whipCost = 10 ether;
    uint256 public minBet = 10 ether;
    uint32 public raceCount;

    struct Race {
        uint32 seed;
        uint8 laps;
        bool settled;
        bool swept;
        bool voided;
        uint64 calledAt;
        uint64 offAt;
        uint64 startedAt; // 0 until the seed is drawn
        uint32 ticks;
        IRaceSim sim;
        uint256[8] pools;
        uint256 payout; // what the winners share
        uint256 claimed;
        uint8[8] order;
        uint32[8] finishMs;
        uint32[] whipTicks;
        uint8[] whipHouses;
    }

    struct Ticket {
        uint256[8] bets;
        uint8 whips;
        bool backed;
        bool claimed;
    }

    mapping(uint32 => Race) internal races;
    mapping(uint32 => mapping(address => Ticket)) internal tickets;

    event RaceCalled(uint32 indexed race, uint8 laps, uint64 offAt, address sim);
    event Bet(uint32 indexed race, address indexed player, uint8 house, uint256 amount);
    event RaceStarted(uint32 indexed race, uint32 seed, uint64 startedAt);
    event Whip(uint32 indexed race, address indexed player, uint8 house, uint32 tick);
    event RaceSettled(
        uint32 indexed race,
        uint32 seed,
        uint8[8] order,
        uint32[8] finishMs,
        uint32 ticks,
        uint256 total,
        uint256 payout
    );
    event RaceClaimed(uint32 indexed race, address indexed player, uint256 amount);
    event RaceVoided(uint32 indexed race, uint256 total);
    event RaceSwept(uint32 indexed race, uint256 amount);
    event SimSet(address sim);
    event CostsSet(uint256 whipCost, uint256 minBet);

    error NoSuchRace();
    error NoSuchHouse();
    error LastNotSettled();
    error BetTooSmall();
    error BettingClosed();
    error BettingOpen();
    error AlreadyStarted();
    error TooLateToWhip();
    error NoTicket();
    error WhipsUsed();
    error WhipRackEmpty();
    error StillRunning();
    error AlreadySettled();
    error NotSettled();
    error AlreadyClaimed();
    error NotAWinner();
    error RaceClosed();
    error ZeroAddress();
    error SimOutOfGas();
    error BadLaps();

    constructor(ICrown token_, IRealm realm_, IRaceSim sim_, address owner_) FeeTaker(token_) Ownable(owner_) {
        if (address(realm_) == address(0) || address(sim_) == address(0)) revert ZeroAddress();
        realm = realm_;
        sim = sim_;
        // The Realm pulls the season pot's share from here (`addToPot`).
        token_.approve(address(realm_), type(uint256).max);
    }

    function _treasury() internal view override returns (address) {
        return realm.treasury();
    }

    /// Laps per cup, as race.ts names them: race n is run for cup n % 7.
    function lapsOf(uint32 n) public pure returns (uint8) {
        return uint8(uint56(0x03020301020302) >> (8 * (6 - (n % 7))));
    }

    // ---------- The day's racing ----------

    function callRace() external nonReentrant returns (uint32 n) {
        n = raceCount;
        if (n > 0 && !races[n - 1].settled) revert LastNotSettled();
        if (n >= RACE_KEEP) _sweep(n - RACE_KEEP);
        Race storage r = races[n];
        r.laps = lapsOf(n);
        // 1 to 3 laps only: a 3-lap race costs the simulator up to ~10.6M gas; 4+ can pass Arbitrum's 32M cap.
        if (r.laps < 1 || r.laps > MAX_LAPS) revert BadLaps();
        r.calledAt = uint64(block.timestamp);
        r.offAt = uint64(block.timestamp) + BET_SECS;
        r.sim = sim;
        raceCount = n + 1;
        emit RaceCalled(n, r.laps, r.offAt, address(r.sim));
    }

    function bet(uint32 race, uint8 house, uint256 amount) external nonReentrant {
        if (house >= HOUSES) revert NoSuchHouse();
        if (amount < minBet) revert BetTooSmall();
        Race storage r = _race(race);
        if (block.timestamp >= r.offAt) revert BettingClosed();
        token.safeTransferFrom(msg.sender, address(this), amount);
        r.pools[house] += amount;
        Ticket storage t = tickets[race][msg.sender];
        t.bets[house] += amount;
        if (!t.backed) {
            t.backed = true;
            realm.markRaced(msg.sender);
        }
        emit Bet(race, msg.sender, house, amount);
    }

    function startRace(uint32 race) external returns (uint32) {
        Race storage r = _race(race);
        if (block.timestamp < r.offAt) revert BettingOpen();
        if (r.startedAt != 0) revert AlreadyStarted();
        _start(race, r);
        return r.seed;
    }

    function whip(uint32 race, uint8 house) external nonReentrant returns (uint32 tick) {
        if (house >= HOUSES) revert NoSuchHouse();
        Race storage r = _race(race);
        if (block.timestamp < r.offAt) revert BettingOpen();
        if (r.startedAt == 0) _start(race, r);
        if (block.timestamp >= r.startedAt + WHIP_SECS || r.settled) revert TooLateToWhip();
        Ticket storage t = tickets[race][msg.sender];
        if (!t.backed) revert NoTicket();
        if (t.whips >= WHIPS_PER_RACE) revert WhipsUsed();
        if (r.whipTicks.length >= MAX_WHIPS) revert WhipRackEmpty();
        t.whips++;
        uint256 cost = whipCost;
        token.safeTransferFrom(msg.sender, address(this), cost);
        realm.addToPot(_takeFee(cost, FEE_WHIP));
        realm.creditWhip(msg.sender, cost);
        tick = uint32((block.timestamp - r.startedAt) * 10) + 1;
        r.whipTicks.push(tick);
        r.whipHouses.push(house);
        emit Whip(race, msg.sender, house, tick);
    }

    function settle(uint32 race) external nonReentrant returns (uint8[8] memory order) {
        Race storage r = _race(race);
        if (r.settled) revert AlreadySettled();
        if (r.startedAt == 0) {
            if (block.timestamp < r.offAt + WHIP_SECS) revert StillRunning();
            _start(race, r);
        } else if (block.timestamp < r.startedAt + WHIP_SECS) {
            revert StillRunning();
        }
        uint256 total;
        for (uint256 h = 0; h < HOUSES; h++) {
            total += r.pools[h];
        }
        r.settled = true;
        uint32 ticks;
        uint32[8] memory finishMs;
        bool ok;
        // No gas cap on the simulator: it gets all but 1/64 of what's left (a 3-lap race needs up to ~10.6M).
        uint256 g = gasleft();
        try r.sim.run(r.seed, r.laps, r.whipTicks, r.whipHouses) returns (
            uint8[8] memory o, uint32[8] memory f, uint32 t
        ) {
            (order, finishMs, ticks, ok) = (o, f, t, o[0] < HOUSES);
        } catch {
            // Starved of gas on purpose (the call got 63/64 and used it all)? Then don't void: just fail.
            if (gasleft() < g / 32) revert SimOutOfGas();
        }
        if (!ok) {
            // The simulator failed: void the race. Every ticket takes back its bets; no takeout.
            r.voided = true;
            r.payout = total;
            emit RaceVoided(race, total);
            return order;
        }
        uint8 win = order[0];
        r.order = order;
        r.finishMs = finishMs;
        r.ticks = ticks;
        uint256 cut = (total * TAKEOUT_BPS) / 10_000;
        uint256 toPot = cut > 0 ? _takeFee(cut, FEE_TAKEOUT) : 0;
        if (r.pools[win] == 0) {
            // Nobody backed the winner: the rest goes to the season pot as well.
            toPot += total - cut;
        } else {
            r.payout = total - cut;
        }
        if (toPot > 0) realm.addToPot(toPot);
        emit RaceSettled(race, r.seed, order, finishMs, ticks, total, r.payout);
    }

    function claimRace(uint32 race) external nonReentrant returns (uint256 amount) {
        Race storage r = _race(race);
        if (!r.settled) revert NotSettled();
        if (r.swept) revert RaceClosed();
        Ticket storage t = tickets[race][msg.sender];
        if (t.claimed) revert AlreadyClaimed();
        amount = _owed(r, t);
        if (amount == 0) revert NotAWinner();
        t.claimed = true;
        r.claimed += amount;
        token.safeTransfer(msg.sender, amount);
        emit RaceClaimed(race, msg.sender, amount);
    }

    // ---------- Owner ----------

    /// Point races called from now on at a new simulator (races already called keep theirs).
    function setSim(IRaceSim sim_) external onlyOwner {
        if (address(sim_) == address(0)) revert ZeroAddress();
        sim = sim_;
        emit SimSet(address(sim_));
    }

    function setCosts(uint256 whipCost_, uint256 minBet_) external onlyOwner {
        (whipCost, minBet) = (whipCost_, minBet_);
        emit CostsSet(whipCost_, minBet_);
    }

    // ---------- Views ----------

    struct RaceView {
        uint32 n;
        uint32 seed;
        uint8 laps;
        bool started;
        bool settled;
        bool swept;
        bool voided;
        uint64 calledAt;
        uint64 offAt;
        uint64 startedAt;
        uint32 ticks;
        address sim;
        uint256[8] pools;
        uint256 payout;
        uint256 claimed;
        uint8[8] order;
        uint32[8] finishMs;
        uint32[] whipTicks;
        uint8[] whipHouses;
    }

    struct TicketView {
        uint256[8] bets;
        uint8 whips;
        bool backed;
        bool claimed;
        uint256 owed; // what `claimRace` would pay now
    }

    function getRace(uint32 race) external view returns (RaceView memory v) {
        Race storage r = _race(race);
        v = RaceView({
            n: race,
            seed: r.seed,
            laps: r.laps,
            started: r.startedAt != 0,
            settled: r.settled,
            swept: r.swept,
            voided: r.voided,
            calledAt: r.calledAt,
            offAt: r.offAt,
            startedAt: r.startedAt,
            ticks: r.ticks,
            sim: address(r.sim),
            pools: r.pools,
            payout: r.payout,
            claimed: r.claimed,
            order: r.order,
            finishMs: r.finishMs,
            whipTicks: r.whipTicks,
            whipHouses: r.whipHouses
        });
    }

    function getTicket(uint32 race, address who) external view returns (TicketView memory v) {
        Ticket storage t = tickets[race][who];
        v.bets = t.bets;
        v.whips = t.whips;
        v.backed = t.backed;
        v.claimed = t.claimed;
        Race storage r = races[race];
        if (r.settled && !r.swept && !t.claimed) v.owed = _owed(r, t);
    }

    // ---------- Internals ----------

    function _race(uint32 race) internal view returns (Race storage r) {
        if (race >= raceCount) revert NoSuchRace();
        r = races[race];
    }

    /// What a ticket is owed by a settled race: its bets back if void, else its share of the payout on the winner.
    function _owed(Race storage r, Ticket storage t) internal view returns (uint256 sum) {
        if (r.voided) {
            for (uint256 h = 0; h < HOUSES; h++) {
                sum += t.bets[h];
            }
            return sum;
        }
        uint8 win = r.order[0];
        if (t.bets[win] == 0) return 0;
        return (r.payout * t.bets[win]) / r.pools[win];
    }

    /// Draw the seed from this block, now that betting has closed.
    function _start(uint32 race, Race storage r) internal {
        r.seed =
            uint32(uint256(keccak256(abi.encodePacked(blockhash(block.number - 1), race, msg.sender, bytes4("race")))));
        r.startedAt = uint64(block.timestamp);
        emit RaceStarted(race, r.seed, r.startedAt);
    }

    /// Close a race 100 back: what its winners left (and the rounding dust) goes to the season pot.
    function _sweep(uint32 old) internal {
        Race storage o = races[old];
        if (o.swept) return;
        o.swept = true;
        uint256 left = o.payout - o.claimed;
        if (left > 0) {
            realm.addToPot(left);
            emit RaceSwept(old, left);
        }
    }
}
