// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICrown} from "./interfaces/ICrown.sol";
import {FeeTaker} from "./FeeTaker.sol";
import {Halls} from "./lib/Halls.sol";
import {IRealm} from "./interfaces/IRealm.sol";

interface IRaceCount {
    function raceCount() external view returns (uint32);
}

/// @title The Realm of Crown (ported from crownfall `chain/src/lib.rs`, on Robinhood Chain)
/// @notice One token, $CROWN; the eight houses are teams.
///  - **Houses.** `join(house)` once a season; you can't switch until the season turns. Everything you pay into the
///    halls and whips that season is favour for that house. Nothing that earns favour works until you join.
///  - **Halls.** `enter(hall)` takes the hall's entry (a fee: 85% to the season pot, 10% treasury, 5% burned) and the
///    entry is favour, as the burned coin was on NEAR. `finish` closes the round. The judged halls (Cups, Signals) are
///    replayed from the seed rolled at `enter` and a chain-proven win adds `entry * grade / 100` more favour. The
///    other halls take the player's word for a win, so that win only counts for seals and tallies, never favour.
///  - **The Library.** Stake CROWN; your five dice are rolled now, Haseeb's when you bid, in a later block. The 5% edge
///    is taken from the stake up front under the fee rule (85% to the Library's bank); a true bid pays fair odds less
///    5% on the whole stake, from the bank. The player's odds and payouts are exactly lib.rs's.
///  - **The Seven Wardens' seals**, with the Gate's toll paid in CROWN under the fee rule.
///  - **Seasons.** `endSeason` (anyone, once due) crowns the house with the most favour (ties: the lowest house index;
///    no favour: nobody, and the pot carries over) and sets its pot aside. `claimCrown` pays a crowned house's player
///    `pot * theirFavour / houseFavour`, once. Claims close when the next season ends; what's left rolls on.
///  - The Hippodrome lives in `Races` (a separate contract, for size). It adds to the pot and may mark a player as
///    having raced and credit whip favour; its address is set once.
/// @dev Randomness: Arbitrum's `prevrandao` is a constant, so seeds are drawn from `blockhash(block.number - 1)`
///      mixed with the round id and the player. The sequencer (and anyone simulating the next block's inclusion) can
///      predict them. Fine on testnet; mainnet needs a VRF or commit-reveal.
/// @dev No owner path moves escrow: the owner sets prices, the treasury and the season length for future seasons,
///      and sets the Races address once. The pot, the Library's bank and open stakes only leave by the game's rules.
contract Realm is IRealm, FeeTaker, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for ICrown;

    // ---------- Rules ----------

    uint8 public constant HOUSES = 8;
    /// The Library is hall 8 (it has no house).
    uint8 public constant LIBRARY = 8;
    uint8 internal constant NONE = 255;
    /// A round must be finished within the hour, or anyone may close it as lost.
    uint64 public constant ROUND_SECS = 3600;
    /// The Library's edge: 5% of a fair payout (taken from the stake up front).
    uint256 public constant LIBRARY_EDGE_BPS = 500;
    /// Out of 6^5 = 7776 rolls of five dice, how many show at least k of one face (k = 1..5).
    uint256 internal constant ODDS_PACKED = (4651 << 64) | (1526 << 48) | (276 << 32) | (26 << 16) | 1;
    uint256 public constant LIBRARY_OF = 7776;

    // ---------- State ----------

    address public treasury;
    address public races;
    uint256[8] public entry;
    uint256 public gateToll;
    uint256 public libraryMin;
    uint256 public libraryMax;
    /// The season length for seasons started from now on.
    uint64 public seasonSecs;

    uint32 public season = 1;
    uint64 public seasonEnds;
    /// The current season's pot (85% of every season fee, unclaimed crowns rolled on, gifts).
    uint256 public pot;
    /// The Library's bank: wins are paid from it, lost stakes and 85% of the edge go into it.
    uint256 public libraryBank;
    uint64 public nextRound = 1;
    /// Seasons whose crown claims have closed (what was left of their pot rolled on).
    uint32 public seasonsClosed;

    struct Round {
        address who;
        uint8 hall;
        bool judged;
        uint32 seed;
        uint64 at;
        uint128 amount; // the entry, or (Library) the whole stake (the wager is the stake less the edge)
        uint64 height; // Library: the block the player's dice came from
        uint40 dice; // Library: the player's five dice, a byte each
    }

    struct Player {
        uint8 seals; // bit i: seal i is yours (0 Gate, 1 Mint, 2 Bridge, 3 Lighthouse, 4 Library, 5 Hippodrome, 6 Throne)
        uint16 hallsWon; // bit h: you have won a round in hall h (8 is the Library)
        uint32 plays;
        uint32 wins;
        bool raced;
        bool joinedEver;
    }

    struct Season {
        uint8 crowned; // 255: nobody
        uint64 endedAt;
        uint256 pot;
        uint256 favour; // the crowned house's favour that season
        uint256 claimed;
    }

    mapping(uint64 => Round) internal rounds;
    mapping(address => Player) internal players;
    mapping(address => string) public nameOf;
    uint64[8] public houseRounds;
    uint64[8] public houseWins;
    /// season => player => house + 1 (0: not joined)
    mapping(uint32 => mapping(address => uint8)) internal joined;
    mapping(uint32 => mapping(address => uint256)) public favourOf;
    mapping(uint32 => uint256[8]) internal houseFavour;
    mapping(uint32 => uint32[8]) internal houseMembers;
    mapping(uint32 => mapping(address => bool)) public crownClaimed;
    mapping(uint32 => Season) public seasons;

    // ---------- Events ----------

    event Named(address indexed player, string name);
    event Joined(address indexed player, uint32 indexed season, uint8 house);
    event Entered(uint64 indexed round, address indexed player, uint8 hall, uint256 entry, bool judged, uint32 seed);
    event Finished(
        uint64 indexed round,
        address indexed player,
        uint8 hall,
        bool won,
        uint8 grade,
        bool judged,
        uint32 score,
        uint256 favour
    );
    event FavourEarned(address indexed player, uint32 indexed season, uint8 indexed house, uint256 amount);
    event Staked(uint64 indexed round, address indexed player, uint256 stake, uint256 wager, uint8[5] dice);
    event LibraryResult(
        uint64 indexed round,
        address indexed player,
        uint8 count,
        uint8 face,
        uint8[5] mine,
        uint8[5] his,
        uint8 shown,
        bool won,
        uint256 paid
    );
    event LibraryFunded(address indexed from, uint256 amount, uint256 bank);
    event Sealed(address indexed player, uint8 seal);
    event PotAdded(address indexed from, uint256 amount, uint256 pot);
    event SeasonCrowned(uint32 indexed season, uint8 house, uint256 pot, uint256 favour);
    event CrownRolled(uint32 indexed season, uint256 amount);
    event CrownClaimed(uint32 indexed season, address indexed player, uint8 house, uint256 amount);
    event TreasurySet(address treasury);
    event RacesSet(address races);
    event EntrySet(uint8 hall, uint256 amount);
    event PricesSet(uint256 gateToll, uint256 libraryMin, uint256 libraryMax);
    event SeasonSecsSet(uint64 secs);

    // ---------- Errors ----------

    error NoSuchHouse();
    error AlreadyJoined();
    error JoinFirst();
    error BadName();
    error NoRound();
    error NotYourRound();
    error NotTheLibrary();
    error TooManyMoves();
    error StakeOutOfRange();
    error BankCantCover();
    error BadBid();
    error LaterBlock();
    error NoSuchSeal();
    error HaveSeal();
    error SealLocked(uint8 seal);
    error NotRaces();
    error RacesAlreadySet();
    error SeasonNotOver();
    error NoSuchSeason();
    error ClaimsClosed();
    error NobodyCrowned();
    error AlreadyClaimed();
    error NoFavour();
    error ZeroAddress();
    error ZeroAmount();

    constructor(ICrown token_, address owner_, address treasury_, uint64 seasonSecs_) FeeTaker(token_) Ownable(owner_) {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        seasonSecs = seasonSecs_;
        seasonEnds = uint64(block.timestamp) + seasonSecs_;
        for (uint256 h = 0; h < HOUSES; h++) {
            entry[h] = h == 6 ? 25 ether : 20 ether; // lib.rs: 400 coin, 500 at Marrow's Stones
        }
        gateToll = 10 ether;
        libraryMin = 10 ether;
        libraryMax = 500 ether;
    }

    function _treasury() internal view override returns (address) {
        return treasury;
    }

    // ---------- Players and houses ----------

    /// Your display name for leaderboards: 2 to 24 bytes of a-z, 0-9 and '-'. Change it any time; not unique.
    function setName(string calldata name) external {
        bytes calldata b = bytes(name);
        if (b.length < 2 || b.length > 24) revert BadName();
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            if (!((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x2d)) revert BadName();
        }
        nameOf[msg.sender] = name;
        emit Named(msg.sender, name);
    }

    /// Join a house for this season (once; no switching until the season turns).
    function join(uint8 house) external {
        if (house >= HOUSES) revert NoSuchHouse();
        uint32 s = season;
        if (joined[s][msg.sender] != 0) revert AlreadyJoined();
        joined[s][msg.sender] = house + 1;
        houseMembers[s][house]++;
        players[msg.sender].joinedEver = true;
        emit Joined(msg.sender, s, house);
    }

    // ---------- Halls ----------

    /// Start a round in a house's hall (0-7): its entry is taken under the fee rule and counts as favour for the
    /// house you joined. The judged halls (Cups 2, Signals 0) roll the seed the round is played from.
    function enter(uint8 hall) external nonReentrant returns (uint64 id) {
        if (hall >= HOUSES) revert NoSuchHouse();
        uint8 house = _houseNow(msg.sender);
        uint256 cost = entry[hall];
        token.safeTransferFrom(msg.sender, address(this), cost);
        pot += _takeFee(cost, FEE_ENTRY);
        houseRounds[hall]++;
        id = _openRound(msg.sender, hall, cost);
        _favour(msg.sender, house, cost);
        uint32 seed;
        bool judged = Halls.judged(hall);
        if (judged) {
            seed = uint32(uint256(_rand(id, msg.sender, "hall")));
            rounds[id].judged = true;
            rounds[id].seed = seed;
        }
        emit Entered(id, msg.sender, hall, cost, judged, seed);
    }

    /// End a hall round (the player; or anyone, as lost, once it's an hour old). In the judged halls `won` and `grade`
    /// are ignored: `play` (the cup lifted each round, or every lamp answered, a byte each) is replayed against the
    /// seed. In the others the player's word decides the win, which earns no favour. A Library round closed here
    /// (walking out, or a late close) loses its wager to the bank.
    function finish(uint64 round, bool won, uint8 grade, bytes calldata play) external nonReentrant returns (bool) {
        Round memory r = rounds[round];
        if (r.who == address(0)) revert NoRound();
        bool late = block.timestamp > r.at + ROUND_SECS;
        if (msg.sender != r.who && !late) revert NotYourRound();
        delete rounds[round];
        bool mine = !late && msg.sender == r.who;
        if (r.hall == LIBRARY) {
            libraryBank += _wager(r.amount);
            uint8[5] memory none;
            emit LibraryResult(round, r.who, 0, 0, _dice(r.dice), none, 0, false, 0);
            return false;
        }
        uint32 score;
        uint256 fav;
        if (r.judged) {
            if (play.length > 128) revert TooManyMoves();
            if (mine) (won, grade, score) = Halls.judge(r.hall, r.seed, play);
            else (won, grade) = (false, 0);
            if (won) {
                // A chain-proven win: more favour, by how well it was played, for the house joined this season.
                uint8 house = joined[season][r.who];
                if (house != 0) {
                    fav = (uint256(r.amount) * grade) / 100;
                    _favour(r.who, house - 1, fav);
                }
            }
        } else {
            won = won && mine;
            grade = grade > 100 ? 100 : grade;
        }
        if (won) {
            Player storage p = players[r.who];
            p.wins++;
            p.hallsWon |= uint16(1) << r.hall;
            houseWins[r.hall]++;
        }
        emit Finished(round, r.who, r.hall, won, grade, r.judged, score, fav);
        return won;
    }

    // ---------- The Library ----------

    /// Sit down at Haseeb's table with `amount` CROWN (between `libraryMin` and `libraryMax`). The edge is taken now
    /// under the fee rule; your five dice are rolled from this block (in the event and in `getLibrary`).
    function stake(uint256 amount) external nonReentrant returns (uint64 id) {
        if (amount < libraryMin || amount > libraryMax) revert StakeOutOfRange();
        uint256 wager = _wager(amount);
        // The bank must be able to pay at least the easiest bid, so a player can always settle.
        if (libraryPays(amount, 1) - wager > libraryBank / 2) revert BankCantCover();
        token.safeTransferFrom(msg.sender, address(this), amount);
        libraryBank += _takeFee(amount - wager, FEE_EDGE);
        id = _openRound(msg.sender, LIBRARY, amount);
        uint8[5] memory mine = roll5(_rand(id, msg.sender, "cup0"));
        Round storage r = rounds[id];
        r.height = uint64(block.number);
        r.dice = _pack(mine);
        emit Staked(id, msg.sender, amount, wager, mine);
    }

    /// Bid that both cups show at least `count` of `face`. Haseeb's five are rolled from this block (a later one than
    /// your stake's). A true bid pays `libraryPays(stake, count - yours)` from the bank; a false one goes to the bank.
    function bid(uint64 round, uint8 count, uint8 face) external nonReentrant returns (bool won) {
        Round memory r = rounds[round];
        if (r.who == address(0)) revert NoRound();
        if (r.hall != LIBRARY) revert NotTheLibrary();
        if (msg.sender != r.who) revert NotYourRound();
        if (block.timestamp > r.at + ROUND_SECS) revert NoRound(); // late: only `finish` closes it, as lost
        if (face < 1 || face > 6) revert BadBid();
        uint8[5] memory mine = _dice(r.dice);
        uint8 have = _count(mine, face);
        if (count <= have || count - have > 5) revert BadBid();
        uint256 wager = _wager(r.amount);
        uint256 pays = libraryPays(r.amount, count - have);
        if (pays - wager > libraryBank / 2) revert BankCantCover();
        if (block.number <= r.height) revert LaterBlock();
        delete rounds[round];
        uint8[5] memory his = roll5(_rand(round, r.who, "cup1"));
        uint8 shown = have + _count(his, face);
        won = shown >= count;
        if (won) {
            Player storage p = players[r.who];
            p.wins++;
            p.hallsWon |= uint16(1) << LIBRARY;
            libraryBank -= pays - wager;
            token.safeTransfer(r.who, pays);
        } else {
            libraryBank += wager;
        }
        emit LibraryResult(round, r.who, count, face, mine, his, shown, won, won ? pays : 0);
    }

    /// Add CROWN to the Library's bank (anyone).
    function fundLibrary(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        libraryBank += amount;
        emit LibraryFunded(msg.sender, amount, libraryBank);
    }

    /// What a true bid pays back in all (stake included) when Haseeb must show `need` (1-5) more of the face: fair
    /// odds less 5%.
    function libraryPays(uint256 stakeAmount, uint8 need) public pure returns (uint256) {
        if (need < 1 || need > 5) revert BadBid();
        uint256 fair = (stakeAmount * LIBRARY_OF) / _odds(need);
        return fair - (fair * LIBRARY_EDGE_BPS) / 10_000;
    }

    /// Five dice from a hash: bytes of 252 and up are skipped so every face is equally likely.
    function roll5(bytes32 h) public pure returns (uint8[5] memory out) {
        uint256 n;
        for (uint256 i = 0; i < 32 && n < 5; i++) {
            uint8 b = uint8(h[i]);
            if (b < 252) out[n++] = (b % 6) + 1;
        }
        require(n == 5, "unlucky hash");
    }

    // ---------- The Seven Wardens ----------

    /// Take a Warden's seal (0 Gate, 1 Mint, 2 Bridge, 3 Lighthouse, 4 Library, 5 Hippodrome, 6 Throne). The Gate's
    /// trial is a drive the chain can't see, so its seal is paid for: `gateToll` CROWN under the fee rule.
    function seal(uint8 s) external nonReentrant {
        if (s >= 7) revert NoSuchSeal();
        Player storage p = players[msg.sender];
        if (p.seals & (1 << s) != 0) revert HaveSeal();
        if (s == 0) {
            uint256 toll = gateToll;
            token.safeTransferFrom(msg.sender, address(this), toll);
            pot += _takeFee(toll, FEE_TOLL);
        } else if (s == 1) {
            // Mint: the Gate first, a house joined (on NEAR: a coin bought) and a round played.
            if (p.seals & 1 == 0 || !p.joinedEver || p.plays == 0) revert SealLocked(s);
        } else if (s <= 4) {
            // Bridge, Lighthouse, Library: Warwick's seal and a win at Cups, Signals or the Library.
            uint8 hall = s == 2 ? Halls.CUPS : s == 3 ? Halls.SIGNALS : LIBRARY;
            if (p.seals & 2 == 0 || p.hallsWon & (uint16(1) << hall) == 0) revert SealLocked(s);
        } else if (s == 5) {
            if (p.seals & 2 == 0 || !p.raced) revert SealLocked(s);
        } else {
            // The Throne: the six others and wins in three houses' halls.
            if (p.seals & 0x3f != 0x3f || _popcount(p.hallsWon & 0xff) < 3) revert SealLocked(s);
        }
        p.seals |= uint8(1 << s);
        emit Sealed(msg.sender, s);
    }

    // ---------- The Ashen Throne ----------

    /// Add `amount` CROWN to the current season's pot (anyone; the Hippodrome sends its share here).
    function addToPot(uint256 amount) external nonReentrant {
        token.safeTransferFrom(msg.sender, address(this), amount);
        pot += amount;
        emit PotAdded(msg.sender, amount, pot);
    }

    /// End the season (anyone, once due). Claims on the season before close and what's left of its pot rolls into
    /// this one. The house with the most favour is crowned (ties: the lowest index) and the pot set aside for its
    /// players. With no favour at all nobody is crowned and the pot carries on.
    function endSeason() external returns (uint8 crowned) {
        if (block.timestamp < seasonEnds) revert SeasonNotOver();
        uint32 s = season;
        if (s >= 2 && seasonsClosed < s - 1) {
            Season storage prev = seasons[s - 1];
            uint256 left = prev.pot - prev.claimed;
            pot += left;
            seasonsClosed = s - 1;
            emit CrownRolled(s - 1, left);
        }
        crowned = NONE;
        uint256 best;
        uint256[8] storage fav = houseFavour[s];
        for (uint8 h = 0; h < HOUSES; h++) {
            if (fav[h] > best) {
                best = fav[h];
                crowned = h;
            }
        }
        uint256 p;
        if (crowned != NONE) {
            p = pot;
            pot = 0;
        }
        seasons[s] = Season({crowned: crowned, endedAt: uint64(block.timestamp), pot: p, favour: best, claimed: 0});
        emit SeasonCrowned(s, crowned, p, best);
        season = s + 1;
        seasonEnds = uint64(block.timestamp) + seasonSecs;
    }

    /// Take your share of a season's pot, if you played for the crowned house: pot * yours / house's. Once; open until
    /// the next season ends.
    function claimCrown(uint32 s) external nonReentrant returns (uint256 amount) {
        if (s == 0 || s >= season) revert NoSuchSeason();
        if (s <= seasonsClosed) revert ClaimsClosed();
        Season storage x = seasons[s];
        if (x.crowned == NONE) revert NobodyCrowned();
        if (crownClaimed[s][msg.sender]) revert AlreadyClaimed();
        uint256 mine = joined[s][msg.sender] == x.crowned + 1 ? favourOf[s][msg.sender] : 0;
        if (mine == 0) revert NoFavour();
        amount = (x.pot * mine) / x.favour;
        crownClaimed[s][msg.sender] = true;
        x.claimed += amount;
        token.safeTransfer(msg.sender, amount);
        emit CrownClaimed(s, msg.sender, x.crowned, amount);
    }

    // ---------- The Hippodrome's hooks ----------

    modifier onlyRaces() {
        if (msg.sender != races) revert NotRaces();
        _;
    }

    function markRaced(address player) external onlyRaces {
        players[player].raced = true;
    }

    function creditWhip(address player, uint256 amount) external onlyRaces {
        _favour(player, _houseNow(player), amount);
    }

    // ---------- Owner ----------

    function setEntry(uint8 hall, uint256 amount) external onlyOwner {
        if (hall >= HOUSES) revert NoSuchHouse();
        entry[hall] = amount;
        emit EntrySet(hall, amount);
    }

    function setPrices(uint256 gateToll_, uint256 libraryMin_, uint256 libraryMax_) external onlyOwner {
        (gateToll, libraryMin, libraryMax) = (gateToll_, libraryMin_, libraryMax_);
        emit PricesSet(gateToll_, libraryMin_, libraryMax_);
    }

    /// The length of seasons started after this (the running season keeps its end).
    function setSeasonSecs(uint64 secs) external onlyOwner {
        seasonSecs = secs;
        emit SeasonSecsSet(secs);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    /// Once only: the Races contract may credit whip favour and the raced flag, so it can't be swapped later.
    function setRaces(address races_) external onlyOwner {
        if (races != address(0)) revert RacesAlreadySet();
        if (races_ == address(0)) revert ZeroAddress();
        races = races_;
        emit RacesSet(races_);
    }

    // ---------- Views ----------

    struct HouseView {
        uint256 favour; // this season
        uint64 rounds; // all time
        uint64 wins; // all time
        uint256 entry;
        uint32 members; // this season
    }

    struct RealmView {
        uint32 season;
        uint64 seasonEnds;
        uint64 seasonSecs;
        uint256 pot;
        uint256 libraryBank;
        uint32 races;
        uint256 gateToll;
        address treasury;
        HouseView[8] houses;
    }

    struct PlayerView {
        string name;
        uint8 house; // this season; 255 if none
        uint256 favour; // this season
        uint8 seals;
        uint16 hallsWon;
        uint32 plays;
        uint32 wins;
        bool raced;
        bool joinedEver;
    }

    struct CrownView {
        uint32 season;
        bool ended;
        uint8 crowned; // 255: nobody
        uint256 pot;
        uint256 favour;
        uint256 mine;
        uint256 share;
        bool claimed;
        bool closed;
        uint64 endedAt;
    }

    struct LibraryView {
        uint256 bank;
        uint256 min;
        uint256 max;
        uint256 edgeBps;
        uint256[5] odds;
        uint256 outOf;
        bool open; // `round` is an open Library round
        address who;
        uint256 stake;
        uint256 wager;
        uint64 at;
        uint64 height;
        uint8[5] mine;
    }

    struct RoundView {
        address who;
        uint8 hall;
        bool judged;
        uint32 seed;
        uint64 at;
        uint256 amount;
    }

    function getRealm() external view returns (RealmView memory v) {
        uint32 s = season;
        v.season = s;
        v.seasonEnds = seasonEnds;
        v.seasonSecs = seasonSecs;
        v.pot = pot;
        v.libraryBank = libraryBank;
        v.races = races == address(0) ? 0 : IRaceCount(races).raceCount();
        v.gateToll = gateToll;
        v.treasury = treasury;
        for (uint256 h = 0; h < HOUSES; h++) {
            v.houses[h] = HouseView(houseFavour[s][h], houseRounds[h], houseWins[h], entry[h], houseMembers[s][h]);
        }
    }

    function getPlayer(address who) external view returns (PlayerView memory v) {
        Player memory p = players[who];
        uint8 j = joined[season][who];
        v = PlayerView({
            name: nameOf[who],
            house: j == 0 ? NONE : j - 1,
            favour: favourOf[season][who],
            seals: p.seals,
            hallsWon: p.hallsWon,
            plays: p.plays,
            wins: p.wins,
            raced: p.raced,
            joinedEver: p.joinedEver
        });
    }

    /// The house `who` joined in season `s` (255: none).
    function houseOf(uint32 s, address who) external view returns (uint8) {
        uint8 j = joined[s][who];
        return j == 0 ? NONE : j - 1;
    }

    function getHouseFavour(uint32 s) external view returns (uint256[8] memory) {
        return houseFavour[s];
    }

    /// What `claimCrown(s)` would pay `who`. `ended` is false while the season is running.
    function getCrown(uint32 s, address who) external view returns (CrownView memory v) {
        v.season = s;
        if (s == 0 || s >= season) return v;
        Season memory x = seasons[s];
        v.ended = true;
        v.crowned = x.crowned;
        v.pot = x.pot;
        v.favour = x.favour;
        v.endedAt = x.endedAt;
        v.closed = s <= seasonsClosed;
        v.claimed = crownClaimed[s][who];
        if (x.crowned != NONE && joined[s][who] == x.crowned + 1) {
            v.mine = favourOf[s][who];
            v.share = (x.pot * v.mine) / x.favour;
        }
    }

    /// The seed a judged hall round (Cups, Signals) is played from; `ok` is false once it's finished or if none.
    function hallSeed(uint64 round) external view returns (bool ok, uint32 seed) {
        Round storage r = rounds[round];
        return (r.judged, r.seed);
    }

    function getRound(uint64 round) external view returns (RoundView memory) {
        Round memory r = rounds[round];
        return RoundView(r.who, r.hall, r.judged, r.seed, r.at, r.amount);
    }

    /// The Library: its bank, the stake limits, the odds and (for an open Library round) the player's dice.
    function getLibrary(uint64 round) external view returns (LibraryView memory v) {
        v.bank = libraryBank;
        v.min = libraryMin;
        v.max = libraryMax;
        v.edgeBps = LIBRARY_EDGE_BPS;
        for (uint8 k = 1; k <= 5; k++) {
            v.odds[k - 1] = _odds(k);
        }
        v.outOf = LIBRARY_OF;
        Round memory r = rounds[round];
        if (r.who != address(0) && r.hall == LIBRARY) {
            v.open = true;
            v.who = r.who;
            v.stake = r.amount;
            v.wager = _wager(r.amount);
            v.at = r.at;
            v.height = r.height;
            v.mine = _dice(r.dice);
        }
    }

    // ---------- Internals ----------

    function _houseNow(address who) internal view returns (uint8) {
        uint8 j = joined[season][who];
        if (j == 0) revert JoinFirst();
        return j - 1;
    }

    function _favour(address who, uint8 house, uint256 amount) internal {
        if (amount == 0) return;
        uint32 s = season;
        favourOf[s][who] += amount;
        houseFavour[s][house] += amount;
        emit FavourEarned(who, s, house, amount);
    }

    function _openRound(address who, uint8 hall, uint256 amount) internal returns (uint64 id) {
        id = nextRound++;
        rounds[id] = Round({
            who: who,
            hall: hall,
            judged: false,
            seed: 0,
            at: uint64(block.timestamp),
            amount: uint128(amount),
            height: 0,
            dice: 0
        });
        players[who].plays++;
    }

    /// See the contract's note on randomness: the previous block's hash, the round and the player.
    function _rand(uint256 id, address who, bytes4 tag) internal view returns (bytes32) {
        return keccak256(abi.encodePacked(blockhash(block.number - 1), id, who, tag));
    }

    function _odds(uint8 k) internal pure returns (uint256) {
        return (ODDS_PACKED >> (16 * (5 - k))) & 0xffff;
    }

    /// What is wagered of a stake: the stake less the edge (5%), which is taken under the fee rule when staking.
    function _wager(uint256 stakeAmount) internal pure returns (uint256) {
        return stakeAmount - (stakeAmount * LIBRARY_EDGE_BPS) / 10_000;
    }

    function _pack(uint8[5] memory d) internal pure returns (uint40 x) {
        for (uint256 i = 0; i < 5; i++) {
            x |= uint40(d[i]) << uint40(8 * i);
        }
    }

    function _dice(uint40 x) internal pure returns (uint8[5] memory d) {
        for (uint256 i = 0; i < 5; i++) {
            d[i] = uint8(x >> (8 * i));
        }
    }

    function _count(uint8[5] memory d, uint8 face) internal pure returns (uint8 n) {
        for (uint256 i = 0; i < 5; i++) {
            if (d[i] == face) n++;
        }
    }

    function _popcount(uint16 x) internal pure returns (uint8 n) {
        while (x != 0) {
            n += uint8(x & 1);
            x >>= 1;
        }
    }
}
