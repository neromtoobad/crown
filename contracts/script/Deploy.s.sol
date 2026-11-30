// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {CrownToken} from "../src/CrownToken.sol";
import {CrownFaucet} from "../src/CrownFaucet.sol";
import {Realm} from "../src/Realm.sol";
import {Races} from "../src/Races.sol";
import {ICrown} from "../src/interfaces/ICrown.sol";
import {IRealm} from "../src/interfaces/IRealm.sol";
import {IRaceSim} from "../src/interfaces/IRaceSim.sol";
import {RaceSimulator} from "../src/RaceSimulator.sol";

/// Deploys Crown to Robinhood Chain testnet (46630) and writes the addresses to deployments/<chainid>.json.
///
///   forge script script/Deploy.s.sol --rpc-url robinhood_testnet --broadcast
///
/// Env (all optional but the key):
///   PRIVATE_KEY   the deployer (gets the whole supply, owns everything; else the CLI's --private-key/--account)
///   TREASURY      where 10% of every fee goes (default: the deployer)
///   RACE_SIM      an already deployed race simulator (default: deploy RaceSimulator, the whole-number sim)
///   SEASON_SECS   season length (default: 7 days)
///   DRIPPER       the sign-in server's hot key, allowed to drip from the faucet (default: none)
contract Deploy is Script {
    uint256 public constant FAUCET_FUND = 100_000_000 ether;
    uint256 public constant LIBRARY_FUND = 1_000_000 ether;

    struct Deployed {
        address token;
        address faucet;
        address realm;
        address races;
        address sim;
        address treasury;
        address dripper;
        uint64 seasonSecs;
    }

    function run() external returns (Deployed memory d) {
        uint256 pk = vm.envOr("PRIVATE_KEY", uint256(0));
        if (pk != 0) vm.startBroadcast(pk);
        else vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        d = deploy(
            deployer,
            vm.envOr("TREASURY", deployer),
            vm.envOr("RACE_SIM", address(0)),
            uint64(vm.envOr("SEASON_SECS", uint256(7 days))),
            vm.envOr("DRIPPER", address(0))
        );
        vm.stopBroadcast();
        write(d, deployer);
    }

    /// Everything, in order, as `deployer`.
    function deploy(address deployer, address treasury, address raceSim, uint64 seasonSecs, address dripper)
        public
        returns (Deployed memory d)
    {
        CrownToken token = new CrownToken(deployer);
        if (raceSim == address(0)) raceSim = address(new RaceSimulator());
        Realm realm = new Realm(ICrown(address(token)), deployer, treasury, seasonSecs);
        Races races = new Races(ICrown(address(token)), IRealm(address(realm)), IRaceSim(raceSim), deployer);
        realm.setRaces(address(races));
        CrownFaucet faucet = new CrownFaucet(token, deployer);
        token.transfer(address(faucet), FAUCET_FUND);
        if (dripper != address(0)) faucet.setDripper(dripper);
        token.approve(address(realm), LIBRARY_FUND);
        realm.fundLibrary(LIBRARY_FUND);
        d.token = address(token);
        d.faucet = address(faucet);
        d.realm = address(realm);
        d.races = address(races);
        d.sim = raceSim;
        d.treasury = treasury;
        d.dripper = dripper;
        d.seasonSecs = seasonSecs;
    }

    function write(Deployed memory d, address deployer) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "block", block.number);
        vm.serializeAddress(k, "deployer", deployer);
        vm.serializeAddress(k, "CrownToken", d.token);
        vm.serializeAddress(k, "CrownFaucet", d.faucet);
        vm.serializeAddress(k, "Realm", d.realm);
        vm.serializeAddress(k, "Races", d.races);
        vm.serializeAddress(k, "RaceSim", d.sim);
        vm.serializeAddress(k, "treasury", d.treasury);
        vm.serializeAddress(k, "dripper", d.dripper);
        string memory json = vm.serializeUint(k, "seasonSecs", d.seasonSecs);
        vm.writeJson(json, string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json"));
    }
}
