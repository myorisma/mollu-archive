package mollu.archive.assets

/**
 * The SHA-256 of what is stored for each enemy picture (the WebP the upload makes from the file; spec
 * 11.1 "Exception: enemy pictures"), by the file's name, which is SchaleDB's icon code. Only the
 * pictures on the list the user approved: 8 enemies of events 864 to 866, not out in Korea yet, have
 * no pin.
 */
object EnemyPictureHashes {
    val ICON: Map<String, String> =
        mapOf(
            "EnemyInfo_AEV_Yoheki_Vulcan" to
                "f903cce31715e91b9e56b19aeda14d0b6f2f98d61e2449ccc5afb21e12c4a862",
            "EnemyInfo_Akane_HG" to
                "c8bf196a184503379df0e78d1653102ec70549212f656f38ad3d1ddc715f8f48",
            "EnemyInfo_Akari_AR" to
                "541f71303f4874afa7feab02d20c0bcec14c5554c337c63bbca3981d674cc5f6",
            "EnemyInfo_Amas_Millenium_AR" to
                "7e60388541447c13cbc07e61be6ea72df7b8a22b623f40cfcbb1aed5f1db9878",
            "EnemyInfo_Amas_Millenium_SMG" to
                "7caccd4dbd971bad8fa8a53b56f4d442371d453d66ac827264214c8b710a250c",
            "EnemyInfo_Amas_Millenium_Vulcan" to
                "7196c9941a82a38d6b01dceccd625f0bcd750b64a6185a545e5dd19dfc6edba0",
            "EnemyInfo_Ambrosius_Communio" to
                "f378c560f50c276bcd49006451a41465c0aff7b9f86e7d616176d6908ecabae0",
            "EnemyInfo_Aparche_Blackmarket_Vulcan" to
                "a27d86f08593219233a06324235e59c3209e531d493e84d38db89c327795c748",
            "EnemyInfo_Aris_RG" to
                "6be7166cacc836d20586cdbff3a33062e9964d8b170b12dd26982b1337f3d4d8",
            "EnemyInfo_ArmoredCar_Wakamo_MG" to
                "2744d4902cd4e0d57a3caf3029d2ca057436f2e7a558969207632a2e69d59a20",
            "EnemyInfo_Aru_SR" to
                "0415db0e3c525811d9b4accab881e19235f92aebd1358f100997ec1a92e8fd93",
            "EnemyInfo_Asuna_AR" to
                "53dc48f5daa73ad546801d4e6a169a35bbae896d2362ff1c8461e5b24cc696e3",
            "EnemyInfo_AttendantBoss_Highlander_HG" to
                "4806f8cf90772aa60375833374cb76ff58bfe0d215d6e018925dfb032ae01d39",
            "EnemyInfo_Attendant_Highlander_HG" to
                "ed9b60330b19532c460f5a76aeb3d95a0500803d08edc73a129efc1a45f06c6a",
            "EnemyInfo_Attendant_Highlander_MG" to
                "85f22e49f7c7119e1b33494a477c142cdf783260737d62b10486923f304a2423",
            "EnemyInfo_Attendant_Highlander_SG" to
                "e903b73c6e95610a6c5fa016a32e3bcf2ec70c09fa9bb1bc7767f1099e0cc780",
            "EnemyInfo_Avantgardekun_Millenium_AR" to
                "16a91bceeb239243f9d32525ae477c5307f130e44410c4facca473674944458a",
            "EnemyInfo_Balltank_Millenium_Vulcan" to
                "fd184f4cad29414ef63b6070ca86721f1516e1404d8ac97931220dfd2f08c4cd",
            "EnemyInfo_Behemoth_Pan-Pan" to
                "212c9715c3fedfdc18d27f3a02650a96e8dd57f3fc199eed259109ce9f01d872",
            "EnemyInfo_Boxcat_LightArmor" to
                "8d9971c65e26a01f6bba95634a09e2b83a031d60e8849366f75ae73873a371ee",
            "EnemyInfo_Boxcat_Terror" to
                "531f4a93a40c2e004663aa48c88f425733c4f2154f0398e4fdba34300af9d338",
            "EnemyInfo_BunnyGirl_Gamble_AR" to
                "5817a27abf9bfa1dfe37d4bfce23f73a97c61b0b1bcb011f7a685ba9f671bb87",
            "EnemyInfo_BunnyGirl_Gamble_SG" to
                "eb17e277a1e32caf33a0ef8b2cc9b3481df3bb67a25d65d33b9bfaa29f0a187c",
            "EnemyInfo_BunnyGirl_Gamble_SR" to
                "c6d7b21a9f694dabafd9fe1afd8afaa10ce728b1b1604766d05669c62951f8b4",
            "EnemyInfo_CH0058_AR" to
                "8a2a18e14888a3b3543c1ee02a5a1029ce01860030a73b410334e629bb72801c",
            "EnemyInfo_CH0066" to
                "3b4c5fb10cfd80388cc85671169df01709251e16c854bd568ae55e6eed6c620e",
            "EnemyInfo_CH0071" to
                "5edde971a6a58a94d7dba6833245ffe6e1376bf552f42734cd3d16e0b0090471",
            "EnemyInfo_CH0077" to
                "6cfa27c3b5a0d3a611b777e384fe72805a4c7dccd32809af6843724f84e8b494",
            "EnemyInfo_CH0079" to
                "8c08a2a2e44fb02a6ecf608a7ba538e9ac4f18e7479323b5d71b96b630cc721b",
            "EnemyInfo_CH0082" to
                "d57cbc3ca78dabfab25069cb49b0906748682f0b9c18570face4d54450ad94cf",
            "EnemyInfo_CH0089" to
                "d83bba84290427385c4db26bfa7f7802a0703eb9ecfb46a6c2ea1e2e637422bb",
            "EnemyInfo_CH0095" to
                "0b827a1cbaa0c6348961460d30e8b756b6c786e06eb66e9baf3929133906644c",
            "EnemyInfo_CH0110" to
                "88b28fcda0e423599bb0cb800538c3c07a60b1971da95440cfbc6e0a3633539e",
            "EnemyInfo_CH0124" to
                "73cc8ac840f23238564d82f7020e1f480a0753bfbfa37b40e8e4e6d601a1b715",
            "EnemyInfo_CH0135" to
                "605fdc5e9b77c9cf2a4f6b9e69e662996ea443cca7f4b92ba7a3d9460b48748f",
            "EnemyInfo_CH0137" to
                "e3215f11f948a7752574308fada7704d61a63a5aaca1f85c0578bca1122baffa",
            "EnemyInfo_CH0138" to
                "b0438409bcbb65d08fa6698f7e60b35f8d188c616f3c1f88c76564e1d4b6ab6c",
            "EnemyInfo_CH0139" to
                "c72689d82708922b22e2151ae0b019989c079f52e8e3973f1501ccfade5ae432",
            "EnemyInfo_CH0155_SMG" to
                "73bd00166452efcdf2a69c565f4524567a985e30f258372bc6410348164eb8e2",
            "EnemyInfo_CH0156_HG" to
                "c5b3fa781ddf5abbee0687b5207a62ac63bdf3c4efee70a984e5d1ff37689d40",
            "EnemyInfo_CH0159" to
                "3cd4bc29fc4a8d7f8f9bdac622a038a815746ff968f40ab944b82258d055748b",
            "EnemyInfo_CH0160_AR" to
                "edaf87826d2aa80bb802eb9d52b31073eb6bdd67f8a5ec161e3a58c20001cfef",
            "EnemyInfo_CH0166" to
                "76b6d92c2a11d40781c59e495cd5be420fb3e97340703b3365e1bf1f0df1c552",
            "EnemyInfo_CH0171_Enemy" to
                "8b024d29fa19127b5da33c7a68594d66b813d261cd250b379739f0c94bb38cec",
            "EnemyInfo_CH0172" to
                "8e62964f1013f3b301d446c7cad41f486a8e8406465fb981648f6f3b6c6eab43",
            "EnemyInfo_CH0172_Enemy" to
                "0954bd2b24bc2d3208bd93233065786bd612016cfa622b8b15c6a3d0c53ceda3",
            "EnemyInfo_CH0173" to
                "134447364df27343468294f04a312eb4ef96d1aa046b645ad530fcc2c629f37c",
            "EnemyInfo_CH0173_Enemy" to
                "598f3e49ac6b053e6a59a34392ddad415e3943f510ae64eb8f5761f369c2d52e",
            "EnemyInfo_CH0174" to
                "276d33b2fefa4f645124c4184c6f20a79e4e70e61ba4f234d53ef2e4735ce192",
            "EnemyInfo_CH0174_Enemy" to
                "f6e0c368ee2b6f75c70919905547609f4a16888ed56876dcd69c17f8a5325e1e",
            "EnemyInfo_CH0198" to
                "478780b20a4d5e0790c35025a2af52e1d136b793aff1c765655a498399698978",
            "EnemyInfo_CH0200" to
                "a0a2bf5cc186bfc15c3e56f711678608f254de586163592fef9be5558a3d14a1",
            "EnemyInfo_CH0203" to
                "07b78c50427f29d817671bb978f27b57c2eab32db4d51cde01c3927118831242",
            "EnemyInfo_CH0204" to
                "14646bb76a0cb9ee6a0c1407d0506c8a0f2c915f72bc26050c7281abf840289a",
            "EnemyInfo_CH0205" to
                "8d34c940d7b5978a1792292f6cb6e52b87089a6809d8b4faa3ae7e4baee3e2a9",
            "EnemyInfo_CH0210" to
                "97349d74c3c2ae015cceb3391cd63a8c69c812922e969c9b53f21144726bc170",
            "EnemyInfo_CH0211" to
                "c160d5970a21b3ccef9f6d4ea1e875c15f074e61f0dcd01cf4839f44cfcfac49",
            "EnemyInfo_CH0213_Enemy" to
                "0be722ac4ff461249f2a69614b6bea1228921212704c61f6afbae6a2e82d3188",
            "EnemyInfo_CH0214" to
                "a80efcb819e639682e132e323d08308a372e836c8efde5aa6665d36e90178a0e",
            "EnemyInfo_CH0215" to
                "9e0c0a2be26021f1f62fcac1c6dabaac38ecea23d73ccdb7c2939897246be0f6",
            "EnemyInfo_CH0217" to
                "570133a021ef6cec42b0a47f7055cb7ce1bf56ced32acc5b50acb926e2ceb4fd",
            "EnemyInfo_CH0218" to
                "876c4f044981171af13440cf48f2c3c3b0a6d4deec6e1c89780300932c21b078",
            "EnemyInfo_CH0220" to
                "6d9373cd38497ccea17c9d759f03d7906e12c436f21e4bab0bfe1232d6612cd9",
            "EnemyInfo_CH0228" to
                "0c668728fc2c0f4488a35d5b7b553fe2df3870c05bf173c5d226fe4689096da9",
            "EnemyInfo_CH0229" to
                "24e59bdd3ae92f83e2bfb1b9c8a65f03c95b9f815b79ecb819a337acfce8366e",
            "EnemyInfo_CH0232" to
                "b08ba959ee80353ff42943c3f1a1f90fd01ca71513056ea7e92fdc4757236bf9",
            "EnemyInfo_CH0233" to
                "1d08925bdd19e52f42d12fe173c7e6b10a5fe4839b9bc2f601e2c71cfbf323bf",
            "EnemyInfo_CH0239" to
                "bd1d1d08c79056ca6713a33283ff0529e441576939cd2bba419b863d285591ec",
            "EnemyInfo_CH0240" to
                "5b84a219dff48f1ee01d4f4824fd53823f07e9321870317b143cde3fc9725d6a",
            "EnemyInfo_CH0242" to
                "92a919aa71aed433f6b412b536fda7bf05f78b928731ed61badc0515e334db33",
            "EnemyInfo_CH0243" to
                "d023c8c781cfdee666c0028961bf828ed8488296198245c8b5e068720cef0f66",
            "EnemyInfo_CH0245" to
                "a1cae9450b1ee99945f7d73c7e12e34e82f62bc97afdb07e59ba64e3dda9f48f",
            "EnemyInfo_CH0246" to
                "c1eeb9ecddcdc5cc5650963990a9b032650fb1e626556676643a667c46d9b1af",
            "EnemyInfo_CH0247" to
                "25f11fd1965aa99610ee2c4eab5f2fa14b93b8991788610f8d1d9be3d2eca52d",
            "EnemyInfo_CH0250" to
                "4d3ea9a9e548b27e7cbf339efaec9b4e8c8d0a7d130d91609ae3a3064569f087",
            "EnemyInfo_CH0251" to
                "aec1f069c2c14511d2adc5f4006bcf245f97881ddb10940a0121be9d4bcc64b2",
            "EnemyInfo_CH0255" to
                "b898addaab36fc47e686af33b0beddd5aa664fc8400d38597ff15bdd06efc7d4",
            "EnemyInfo_CH0259" to
                "e78d91891c82bf2a31783bc1257604e300349dee0e22b6a4c60f6221e0f155a0",
            "EnemyInfo_CH0260" to
                "dd5878728caa44c02f55efa9fdc408c4a7672d01f67775edd56bf22000b717c8",
            "EnemyInfo_CH0261" to
                "12ccaf5912ac4a069b3a270e739324c3d6a68557b7545e86f71f5a7a3c258447",
            "EnemyInfo_CH0262" to
                "a63946f2ab96f2a2e9e7fe78c9e2a8f9eb59c6a8329d0c5c2d87dda10729fe0e",
            "EnemyInfo_CH0264" to
                "6de77de3e026ac824a50e3f8bdc0bf45b5215c3b00d7474c1beca7b0a963d7ee",
            "EnemyInfo_CH0265_Enemy" to
                "da20ccf223d2c3fd8d6c8359c0443762daa3ea5a38d2d4cb9307b2d3b1dff072",
            "EnemyInfo_CH0266" to
                "09f0a2bdb72c5108aba04bba99334aaf50ad0e9e45f7c6e551a0c9d1ed3dd617",
            "EnemyInfo_CH0267" to
                "7005f5a5e283eacbe6effb31c6c4aebc91a2665a13a621b50a5392fe21eee8de",
            "EnemyInfo_CH0269" to
                "870085443c58f3cb046e6d1ef2f4814b4562c045384d7c229bac5d1584af1bc3",
            "EnemyInfo_CH0270" to
                "96c154c289948ebf4a069af7716596c9c884c52c4e4603d65b0191f77a52b990",
            "EnemyInfo_CH0271" to
                "b4fb6335102711357e59d3e303dda2d69a08ce5c8f9647de71db31951471887a",
            "EnemyInfo_CH0273" to
                "ea1b09dcfeff01e3438f15e41c91a70096d18689643eda9dca7355db2b4652ce",
            "EnemyInfo_CH0274" to
                "04fc08b5698c8847362e448540e00969d3d6599ada9b1d86acc1947673278b79",
            "EnemyInfo_CH0275" to
                "e9b780c97ca104ed0cfb9b4b579ea053134603c487023777cc13eb926a825aec",
            "EnemyInfo_CH0284" to
                "f98c03137187ce0263a49856968f100a27827142ef7628eed09e29b48bee63ec",
            "EnemyInfo_CH0285" to
                "3dd0a1a7add291e40e1d8b870588154e822c8e306616f031374b525634797542",
            "EnemyInfo_CH0286" to
                "815bbcff953f64cdfe8f22751b2afef788aa736c403feefdae2b8623fdd5bbae",
            "EnemyInfo_CH0287" to
                "b1cc2fcf3e6739b34e2f82b241ebbbe42b2c17df85f628fe8450577bdd83295b",
            "EnemyInfo_CH0288" to
                "8c04fe76a2f0159eeac54ba49eaee5d8ca4dfe3b2af728875adf5be593820f9d",
            "EnemyInfo_CH0296" to
                "f1791a95eecb0905caff4ff08c4472482f096c97707e605823170f98b1b84b0c",
            "EnemyInfo_CH0297" to
                "ba532735dac3b86350d544df716a8dfe6b162eabcaa54a437c7dc6663e834fb3",
            "EnemyInfo_CH0300" to
                "544d9f8ce549f316995e27d3296dfce6bd3368e2c697af477be1dca4a8824034",
            "EnemyInfo_CH0301" to
                "f345f81a787fd4605c23dce2f524a88672633b592ba7f0994557e35464e582b6",
            "EnemyInfo_CH0302" to
                "e5431bc766c634c52c1e46d18fb0d47cb5d22261beaed23d51a62ed5c2f220c8",
            "EnemyInfo_CH0304" to
                "1e76044a3bb488f94614af0ad24dff56f5b5b1de72e82a5c1b66302898a2dda3",
            "EnemyInfo_CH0305" to
                "16ec780d7b5793c8692e2d33c905258b37500efaf837633b6a3ecf03b8bb9f8b",
            "EnemyInfo_CH0306" to
                "bdd1373b0ff903603ebadcf65055a4347b6f4978baeb1e710342c2d66ebd7496",
            "EnemyInfo_CH0317" to
                "84c83e44592f7818744e1c5278b651b123fe6c8cf6ab3864f4a0ce73df93bf75",
            "EnemyInfo_CH0318" to
                "bdb2f6523f32db687a3ca6ca0e3c6816bbf8af79211ba35b32b38bac7cca1db6",
            "EnemyInfo_CH0320" to
                "86667f1e8a7af46876332c1a7366d99cc54b3bb07a98817e810eacf6bd16ba69",
            "EnemyInfo_CH0321" to
                "d3fb87ace02cfd6e5240f9eaa6e3deaf540f0bf229f79d9e2db0cce599130401",
            "EnemyInfo_CH0325" to
                "387a3caf77adc5c23e7003a540780601ecb322bed108efdc23e09e3db7f3cd4e",
            "EnemyInfo_CH0326" to
                "e8379fcc6444adb71bc8e3757d3fc5d05f3a60f5c82ab0d1a31635d1f07772c2",
            "EnemyInfo_CH0331" to
                "3ae48fbb84ddf9e88153cf3a1769339bd9edba3c91141649bf2b4c7d613ac969",
            "EnemyInfo_CH0333" to
                "62f58b7d86db428cd74eef53d062366b0bcd84d489c5b5fc157f8921bb255efb",
            "EnemyInfo_CH0334" to
                "5694200d32466cc3e816371a8e4406d4bb2aec98372aac81d90f70760b5efe4d",
            "EnemyInfo_CH0335" to
                "f494b0ecc350165b3ec65e89ad955806e31ed787706bd418bf665385c73b2195",
            "EnemyInfo_CH0336" to
                "f90f90fe1880aa4d50d4ff6d61df2ca85bc68e9f3cc5c501cd618513f6d3050a",
            "EnemyInfo_CH0337" to
                "bb15ef38b8ef1b0e6c0b2bac02eac1916a057f4c3179300bd9567e54f6b00dbc",
            "EnemyInfo_CH0355_01" to
                "ccb019a28c54ec6b62625989c9d164add0ffa94da8abe1801c571ac7ad807475",
            "EnemyInfo_CH0355_02" to
                "5f1e0eb3a393f44bb45055c83dc46ca3fa331db3625e1e72bbe34c73f2b97f27",
            "EnemyInfo_CH0356" to
                "86d3c94c8868dc2fc2aa0b97ab72c2938170b2c38be8e7929a5c96caaaad45eb",
            "EnemyInfo_CH0368" to
                "e62f2f4f4674c552626b2e464e4cdd61d00a293a46fcd25a30aad90cc5c06616",
            "EnemyInfo_CH0369" to
                "fef188f1eb87b69502ca1d258935019148cbd8b4c422e4ffb63e7ba2377a62e0",
            "EnemyInfo_CH9996" to
                "1c7b2b849d3b621fcb9d97a5fceb5ff802c64861b7faae3c45ab910193337028",
            "EnemyInfo_CH9997" to
                "7feaf19763cb3bc93222452a7a5d4c9f3ab8e446f0bdc8f7ce5a13c6e069f234",
            "EnemyInfo_CH9998" to
                "ae9fbdc0f67797f5aeda81bd803403cfc9196892acb59f48bf0269a0742d4a54",
            "EnemyInfo_Cherino_HG" to
                "2eab208a832087665d248006e9c70ef1ae5cc5ce7eab7f502392e15b9e5b1a62",
            "EnemyInfo_Cook_GenbuStore_AR" to
                "56c9114c19effdacc79334f8d73c6be66588b2e74f2455a7fd02d8ea3a27ea8c",
            "EnemyInfo_Cook_GenbuStore_MG" to
                "2e093a8598f0de638bcb4e038440ab9f6b484666f9bd6c188b9db95c70475274",
            "EnemyInfo_Cook_GenbuStore_MG_Bottle" to
                "f0262100d3bba68c04126f689535e6b918dc7f68629f94025b514b1ad8ef2baf",
            "EnemyInfo_Cook_GenbuStore_SG" to
                "9b07f2ad99d7fc54574becf927f462f85e07add08ee0fad16cf7837b1328a4ff",
            "EnemyInfo_Crusader_Kaiserpmc_Cannon" to
                "b4fe3a73343a3e4f7532248ed5b4c1f41cdaabbc02e804b7299ce52d6b7c755f",
            "EnemyInfo_DroidThin_Hippie_AR" to
                "95f96a1397bc8e682147adc632ad55ad45d4ecdb2975b403309c13de3ff4ed56",
            "EnemyInfo_DroidThin_Hippie_HG" to
                "39f12158f99771584196fc38743cab3ec57b1224ace5aab811bca959302cd2b9",
            "EnemyInfo_DroidThin_Hippie_SR" to
                "9c37b54d0da84bd5077f6a45232c3c6c77df4d5db6a0eeb3224c4d65b70a6a41",
            "EnemyInfo_Droid_Blackmarket_AR" to
                "c753f5035cc921daa190e1fede7dd8f4fd45f0b4d80d129eb43ea3a1cd7ff1f7",
            "EnemyInfo_Droid_Blackmarket_RL" to
                "ec8d01f56b8a7aaf93c940d439f63e1240c82b75280ba9d6b64e6f0a4ee10313",
            "EnemyInfo_Droid_Blackmarket_SMG" to
                "22a188ac80a4c7dc58a50e39334431823ddca5370f89018d5b25c6f892e53dcb",
            "EnemyInfo_Droid_Decagram_AR" to
                "4a4da956fae46b7747bf4d90af116b2d855bb7c77c0fe070905b77f0079ec6f8",
            "EnemyInfo_Droid_HelmetBoss_SMG" to
                "a934b6245f798a07b3ba549985de7c7789d5af687e73e86333de17d2103251d4",
            "EnemyInfo_Droid_Helmet_AR" to
                "3653faaea58a1a51c5d0a8350b3a88fd12f7300468c19c92b0c588df3411f4fe",
            "EnemyInfo_Droid_Helmet_RL" to
                "42776253303efb61e2bc57e73957866e2e044889dbcfd43d0286d2dbb4eb8993",
            "EnemyInfo_Droid_Helmet_SMG" to
                "567e2b723add06ec4953941b16832dc25973b21c39508eeafd36da92b6719348",
            "EnemyInfo_Droid_Kaiserpmc_AR" to
                "4ee144e7e7720e2796c1fc5a0ce9dfe3e96c83c551df922472648fe8286de2fd",
            "EnemyInfo_Droid_Kaiserpmc_RL" to
                "ed7299062c79f1fa7fdc3e0ecebe87f8408ad28b127f60be5e2e8c1fa109c304",
            "EnemyInfo_Droid_Kaiserpmc_SMG" to
                "4fa6e7d4cb64ef1fe25f58c22680e746a4e461d871dfe803f4ad65309c245b1d",
            "EnemyInfo_Droid_Kurokame_AR" to
                "ccb7ce380b12e10b11a6b2b20bfb6d6d3ca1b0e495d6827edb049b9e1d6d535e",
            "EnemyInfo_Droid_Kurokame_RL" to
                "e0aceba6849f6f53268e56ac3e54f58f7b8b4da36e79889b8db146879aadc405",
            "EnemyInfo_Droid_Yoheki_AR" to
                "f5f233e5c14782b616829308340baabd64bdd4ab37820f7747055841566f2094",
            "EnemyInfo_Droid_Yoheki_RL" to
                "7c138471007c3ca22c0abcff88b360ccc33e132866b7fedbd89b2fa394df4e8a",
            "EnemyInfo_Droid_Yoheki_SMG" to
                "0f15cae4a3cded03508d4fd4af48935dcf3bf634988ea51a8b409c0c5462d3d9",
            "EnemyInfo_Drone_Blackmarket_Missile" to
                "c10d64f5fd464842137b5446dd477fc7fb4ec94d3f7753d2f221cbfe7a8f0060",
            "EnemyInfo_Drone_Blackmarket_Vulcan" to
                "89beacee4c836ecb0631a3878914a75656cdfb910716b0e43839e69951c7cf7f",
            "EnemyInfo_Drone_Decagram_Missile" to
                "042007fcfbd52cb32756280ce1beb4c552d2e0fadfe3c4e3585977001df61844",
            "EnemyInfo_Drone_Decagram_Vulcan" to
                "8eb9bea95eb19cac2a85fceddb84b493a6c2cfb0101ebf990dc4bf0d1d246a0c",
            "EnemyInfo_Drone_Kaiserpmc_Missile" to
                "5542d1a958fa6063fbd61d1cdc97c1c44c94f83b3ac5d5858c568fbf67371e95",
            "EnemyInfo_Drone_Kaiserpmc_Vulcan" to
                "6522d3d2b69bd988fa96dc952c804104577bfcdb61c98f88c571e799fab986c2",
            "EnemyInfo_Drone_Millenium_Missile" to
                "4a9ea61ce82e6c01a34c71d631877d44d2207ca1a14494789fb8d1821616e825",
            "EnemyInfo_Drone_Millenium_Vulcan" to
                "b67e44f4da2835ab8362076e457759ba5ea5d25323dbb0973f62b0144e1f1975",
            "EnemyInfo_Drone_Yoheki_Missile" to
                "85b286f6547ae852a18ec7923ecc90d76bb37c13ca1d1ed4afd164d129b3de00",
            "EnemyInfo_Drone_Yoheki_Vulcan" to
                "c015156f1115aaadd14ee8de8a24780b0ddf25a1431e91bab082208a0e915893",
            "EnemyInfo_EN0007_ORIGINAL" to
                "abc0012325bf4408d9a41be1eac49f6e4720763dfb5e2256d0e03de541d501f7",
            "EnemyInfo_Flavia_YustuinaSwim_RL" to
                "4585cce040049a5bc72bfe67028bf06d63b281ba29b5aa4c759fd75d866d561e",
            "EnemyInfo_FoodTruck_GenbuStore_MG" to
                "d739a57df511a64cd01e26ab0112c70b8743a3c9bd56b587a555a7412b5330ad",
            "EnemyInfo_GasMask_Arius_GL" to
                "a8ecd89ae101c179c61aed03ec1feb91a7bfd78ae578169ec33bd4d266970b99",
            "EnemyInfo_GasMask_Arius_HMG" to
                "7197790a93f1c879c1e949c46537482859ed6e62c59b96dfac9f5907967f728d",
            "EnemyInfo_GasMask_Arius_SMG" to
                "2435bcc1fec19540bb4acd817a05b12cda6981f8830d43dba56302d32d2960f3",
            "EnemyInfo_Goliath_Decagram_Vulcan" to
                "0e3edab099da2b4d3235ec8819a6ec85db4857e41ee880133470fcd1e0a43df7",
            "EnemyInfo_GuardTurret_Kurokame_Grenede" to
                "199381f0dc6d399ec8a7cc642a6ab4f2473f6ce06656dd893b6c0a0758dfb83e",
            "EnemyInfo_Haruka_SG" to
                "e3842edb43cffdc779304fcc0a5d6506ff0a17c1dc533243cdc20cd1dce78426",
            "EnemyInfo_Haruna_SR" to
                "3d49cc26837134cfad45c90da79b199269f898e2fbbcbd6c1bbdd51bbe48a4ec",
            "EnemyInfo_Hasumi_SR" to
                "f0d8528651cf34369124d04c03d6ff52441e5c154694a981596d5a9ef9f96b91",
            "EnemyInfo_HeavyTank01_Helmet_Cannon" to
                "3cb8edb0513a8a838f09ef43f8c46fdcfd8e27f6e334a252140d6b7bde6913bc",
            "EnemyInfo_HeavyTank_Blackmarket_Cannon" to
                "c85803d86ddec9544df773a00fcced28c6972d4df7c4126bf58fd0d37654622f",
            "EnemyInfo_HeavyTank_Blackmarket_Railgun" to
                "2aa3796e6921ea42a9b14c5fbbe49a29dee0b08d4d389c3aec7f945d855c748c",
            "EnemyInfo_HeavyTank_Decagram_Cannon" to
                "88b7e210aea56d82ffba1a54a7201481fdf1ee191223befaa5ea47259f065c20",
            "EnemyInfo_HeavyTank_Decagram_Railgun" to
                "89f0eb11b62a9e94bd1341889abeac6052e373326e6d67034137811f2316ec95",
            "EnemyInfo_HeavyTank_Kaiserpmc_Cannon" to
                "f743812afdb40c7a924efeb77c18c1adfd89050fd1ebc441b184eaa91d0860ee",
            "EnemyInfo_HeavyTank_Kaiserpmc_Railgun" to
                "2558fc4823512b930452e29ed41f544bded845bccf01ec6ae2de8c8413975904",
            "EnemyInfo_HeavyTank_Yoheki_Cannon" to
                "57ee624a91b651c4d8ec4cf04f81afd687ff020f2740eb8a99cfd9c3b7f9b509",
            "EnemyInfo_HeavyTank_Yoheki_Railgun" to
                "44ba1d042a05255338b73df1dcce459780f32037441c96a43087e53ec4e08dc2",
            "EnemyInfo_Izumi_MG" to
                "0b38fe20667d421b0ef630454e8e84d5ff835b6ff1e60b35045b432783fbda98",
            "EnemyInfo_Izuna_SMG" to
                "6c44e89197c0a7c17571684db4d145a54e4f5f3c7c46d7a2f82ff728fa193061",
            "EnemyInfo_Kaede_HG" to
                "1d60d63e9de425997e0569bb3565cebdb0ca96100a4f4a40cda2120dfd03f1eb",
            "EnemyInfo_KaitenFX01_Kaitenranger_AR" to
                "552533e1ece052f469fc05213fe69e707b53e6f69d0e0f84cd6f591b38e612e9",
            "EnemyInfo_KaitenRanger_Black_HG" to
                "8d3f219c146c01233ba30845a81d1e8d5793a9c316c3e774ea2eb57d44618cf6",
            "EnemyInfo_KaitenRanger_Green_HMG" to
                "fa5736e04a5dca32956b06626f9824fe114697dfe96d8d49b23877c41871ae67",
            "EnemyInfo_KaitenRanger_Pink_RL" to
                "822e98b46a2c3033822c6e0abf111601632869254694c1331c45f7666945290d",
            "EnemyInfo_KaitenRanger_Red_AR" to
                "405f43bb56d93983aaa9c8444da8d0720b1db637f4893c8cf8f5a2d177362eef",
            "EnemyInfo_KaitenRanger_Yellow_SR" to
                "c757f93c400adb8201c7ac7deb09731051b5438140198883b97607918b5da2c7",
            "EnemyInfo_Kaito_Trinity_HG" to
                "4ac748d50716496fe1a07ff2462b064ef7b39fb2c6e47dbc07d87908ed4eae54",
            "EnemyInfo_Karin_SR" to
                "1bea68738eaa76c78b672ea3c5f5f46a2306cf5d68b1a32f9c0acdca7537540e",
            "EnemyInfo_Kayoko_HG" to
                "e0f459f5bdf824611a8d17c5628863bd64fbf18e08894c59bba08486f17aeef2",
            "EnemyInfo_Kether_Decagram_Cannon" to
                "ff3c0bfa4a4ed6096ec7ff42abe257e831cad1e9968f2e07cab81b1285c0d83d",
            "EnemyInfo_Kether_Decagram_EMP" to
                "119614de30557822172c1309dd8058135815bdc8302a3264630bcba9b527cbd9",
            "EnemyInfo_Kether_Decagram_Vulcan" to
                "00ba91a07ca71379a14a7a7782e99b820685a9b03822d9b0cdb512fcf1820612",
            "EnemyInfo_Koharu_SR" to
                "f3baf79e575eb522961d06f39e66a52e48b5023b8a918f81dd2795f50701d0ee",
            "EnemyInfo_Komakaze_Helmet_SG" to
                "0cef292eecf07655563478c6317ce4aff9c5d2f56b918ead0b66bb7ddfdeeea2",
            "EnemyInfo_KumabotPapa_Slumpia_SG" to
                "5cdccc8ff6f95b8ca3e2e29b69f44577c9c891abfc2b3d56e773e786363e60d7",
            "EnemyInfo_LadiesBoss_Biker_AR" to
                "09bcbf46d974386606f73c2cd8dc25a8b47f459f7c07a2bdbbb6ba338df1ae43",
            "EnemyInfo_Ladies_Biker_AR" to
                "09107ad9ca6c3c5aa33bf5f1da6b98d821de0a00fd8b277369994396a5f980d1",
            "EnemyInfo_Ladies_Biker_MG" to
                "98574282819465f57ef165f015a109dfeaa39ab7729dcc18a487843544f26be8",
            "EnemyInfo_Ladies_Biker_SG" to
                "d23354ec9fdf2fde61da4bd696644b48ac8de6639bfe78e2ea529e2549336f1b",
            "EnemyInfo_LightTank_Helmet_Vulcan" to
                "12b681465d083abae42fed8d5fbb53e9fe20bbf9aeedbad8ae71e06352961a12",
            "EnemyInfo_Mafia_Genryumon_AR" to
                "77a078e62084c4fad951dc6bd0ec0ab7af856685a232913f44f403f3d0844552",
            "EnemyInfo_Mafia_Genryumon_HG" to
                "426a7bad3b35d9026b8bdbe097d36c5406cb0f761aa9153fa3992541a5d26b79",
            "EnemyInfo_Mafia_Genryumon_MG" to
                "30dd4c892d5331d3165f1a218c24a51fbb79ce7d916a2b86bb7b6887596cb05e",
            "EnemyInfo_Maki_MG" to
                "91e230227a73196975cd947b92f6ecb28bbcd60ab4c2c5a06b153666f74570eb",
            "EnemyInfo_Marina_Original_SMG" to
                "af5d11c5a601436b8d8fd9fdf4d686c05889f63ecb6898374e85e477907d8279",
            "EnemyInfo_Mashiro_SR" to
                "26dfb268a0f57c7aef54aa331c1f06584501b18a8787e8c60dad6106cc4768ec",
            "EnemyInfo_Masked_Kyogeki" to
                "b28789b87cdac1add8b7c14dfcc7ba95e3144adfdcec81209d5312e86f77b055",
            "EnemyInfo_Meca_Crocodile" to
                "7b5d9174667c5c68d205a425e718c2ff7508d439581427d5fda6eba4edaad3f7",
            "EnemyInfo_Megu_OnsenDev_FT" to
                "3ef9904eb19b12d5c2c6d2b675cadb5fa3de64eac1da626164e89629ad93969f",
            "EnemyInfo_Midori_SR" to
                "08d089ea2d520faecd6c7ef5e03a92491648b5280ce2f3700bccb4be7eed8693",
            "EnemyInfo_Mimori_HG" to
                "6c2ba302836fad26b16766f53e3eb4aaa3819c3f2e1f47eb44db5690cdb813d7",
            "EnemyInfo_Moe" to
                "7a54584a272fb69e70dfe70de9fb2d5ea850cddebae97e4122cd47b6a401ecab",
            "EnemyInfo_Momiji_default" to
                "a795cfa9385236feae827e44b49d9a22e096064a610ce2ced90e7bde1d9a88d9",
            "EnemyInfo_Momoi_AR" to
                "8583bbfa661ed372b25dc8413dabd26ba735a768e2bdd4dbc0943a7b1154251d",
            "EnemyInfo_Mutsuki_HMG" to
                "8be7a76f118c15bdf0cde2e07425f884adedb5d2a51a950865f6594de4ed0976",
            "EnemyInfo_Neru_SMG" to
                "1c2c6fd50804974261e4103b7c43b7bee73df40c8b0911caff569e86db5ce76f",
            "EnemyInfo_Nodoka_Original_SMG" to
                "49424bc167ef11be54da970cfae3d0ec25d36b96588b152d5562b7e2ec8e3833",
            "EnemyInfo_OnsenDev_Bomb" to
                "b417fad39f3384a9e664adba93b8411d35648ec87116992e52539a21f90d040b",
            "EnemyInfo_Pina_MG" to
                "4a3488154fbf44925e89dfbc2d43bb17846d63418441c8176e9cb9ddadb1987f",
            "EnemyInfo_Police_Valkyrie_AR" to
                "80480a8378306d9c3a9fe14e1046039cae97aa022244f44d1bd5890130d70449",
            "EnemyInfo_Police_Valkyrie_SG" to
                "ea6ebe230563fbb34c18891cf826ee885667c7e0d9924fcd4b75da2ffa81a5ec",
            "EnemyInfo_Police_Valkyrie_SR" to
                "511eed2112917f06abfde291de8a612c04512e6086cadb177ed81b2b7e3fad2d",
            "EnemyInfo_PowerLoader_Kaiserpmc_Vulcan" to
                "49ab566c7c1a8cd1708e1b3f3f7e6fb49c1d7b0b249077eb68d8ffee94077ac0",
            "EnemyInfo_PrefectBrigade_Wildhunt_AR" to
                "328bb1047926148fd96e2fb425b1f36f19462d2b7b0e69f4d000192f645eeca5",
            "EnemyInfo_PrefectBrigade_Wildhunt_HG" to
                "f681536ceb46825d2571618228055ea08a6afff819260e3aa9130d9661b5a4a7",
            "EnemyInfo_PrefectBrigade_Wildhunt_SR" to
                "2dbd0bdcf6563e077a4003d800436b8c74e841871dccf276cad7f545d7fa6596",
            "EnemyInfo_RoyalGuard_RedWinterSergeant_AR" to
                "3ac4d3c62de32065ab55ca5a1fda47ad50a8c3638dafcdcfc0ba5f4a34c860eb",
            "EnemyInfo_RoyalGuard_RedWinter_AR" to
                "e527bbfa594e0b8e7eeab8315dd8c3096783613e523a77b76af663dd7beb0dde",
            "EnemyInfo_RoyalGuard_RedWinter_GL" to
                "1c34c01a1fc2889dd8f1b34474b82b9ea81c246e498bf431ea53d6300af6042e",
            "EnemyInfo_RoyalGuard_RedWinter_SMG" to
                "3694c4582dcd6ae6d6851ec2335ca30cc0239591643f461161b5cfee1145c174",
            "EnemyInfo_Saya_Original" to
                "52f2136430adfe77e531fce1a46e1a9324f627f463b28e2b6a39568cf38c6b83",
            "EnemyInfo_SchoolGirlBoss_SukebanSwim_MG" to
                "fa6e9098ed555f1f691c2eae6b347921e7506a6b3b0b39acb0e5e0003369080c",
            "EnemyInfo_SchoolGirl_SukebanSwim_MG" to
                "04ce6ef9d7c4bf36bb61868fb6784c9260202f360829595c737628c0d7fac80e",
            "EnemyInfo_SchoolGirl_SukebanSwim_SMG" to
                "64b04fab2d0b80f019a7b37a79cb0c2eee2128bb4f5edb18b64f45d27c933196",
            "EnemyInfo_SchoolGirl_SukebanSwim_SR" to
                "a94cf9209f7b91d6d29592fa6d2ca1417964a9c564212d6eb47b2ed6db4f49b4",
            "EnemyInfo_SchoolGirl_Sukeban_HMG" to
                "18991073760af75dd2f0d4beb823d8c9ee623a97e0d8ca4899ffe2d6956929a9",
            "EnemyInfo_SchoolGirl_Sukeban_SMG" to
                "ce96d27832b14765b163f9a4bb22950f669304d02517eea603c54cc74e91e18a",
            "EnemyInfo_SchoolGirl_Sukeban_SR" to
                "f516da002139461dcd0a8601455a14a3005cac93b4af1ea875606676310ce096",
            "EnemyInfo_Shigure_Original_GL" to
                "aef2cebcfffd168e410d0324737744d8fbe3ff4637ada775502744278c453e9b",
            "EnemyInfo_Shizuko_HG" to
                "5ad4ce3c5659c7f52169e7c6bc4ecaa011ef4e581e8b249b89583a22cbb593db",
            "EnemyInfo_Shun_SR" to
                "48f00d2b24ae44bd6f8a65351027e0e9aab32e3c479699873e5b37e0020bac44",
            "EnemyInfo_Soldier_Blackmarket_AR" to
                "1e5caf92c76686e525814eeae5f4ce66b11850682e3a19069ca1918e0ff92149",
            "EnemyInfo_Soldier_Blackmarket_RL" to
                "9b4b99ac71e3fc9027955e8443377ba2c3961099c65778e97926a36471c48514",
            "EnemyInfo_Soldier_Blackmarket_SG" to
                "7b7eca6dc569a0030e38f394fbbcbdb05c15c0484823a42eb3683ae93cde1756",
            "EnemyInfo_Soldier_Blackmarket_SR" to
                "19b3490f76b00a943619cd230e217b660c739481b8c9ba2f0aec13d5a7eafcc4",
            "EnemyInfo_Soldier_Fuuki_AR" to
                "59a0c91b3b948801c44584e7d2054bc391ec31da7f4c9c8c403030cd482ed9f4",
            "EnemyInfo_Soldier_Fuuki_MG" to
                "8c12d2c11f1f218add1fcbe056ae0923d15575e0bb3599d6181ef4f337d9583c",
            "EnemyInfo_Soldier_Fuuki_SG" to
                "61bc50a3d2d1468af0c16ddd655e2d9a5bd3e30a34d042c7ea1e7a8e0660c780",
            "EnemyInfo_Soldier_Fuuki_SR" to
                "138246207eb9c70e952a370ae90323842750b192a79f7338a4c753f6cd3f2a4d",
            "EnemyInfo_Soldier_Helmet_AR" to
                "afb76aeb64eaeea3c2570bc7bba8d72ce59d44e18882927218cfaf253a9dc5ed",
            "EnemyInfo_Soldier_Helmet_SG" to
                "e0da17138276787582b9ca986137bd052e843de1bf14f91c0b61bd7efac55c6a",
            "EnemyInfo_Soldier_Helmet_SR" to
                "5ce714be2b52fdeb458717207f410ddc65aa8015a9fb7683c58a264a42b17b10",
            "EnemyInfo_Soldier_Helmet_aranchino_AR" to
                "efa858b959ea4da8bcbf470508270b2ecd3b86ef6055e33cabd0e599b353ce06",
            "EnemyInfo_Soldier_Helmet_aranchino_SG" to
                "777eca4e55c22bb940e40d479fec49e8b908b3f2c44944b6f3b34951876028c6",
            "EnemyInfo_Soldier_Helmet_aranchino_SR" to
                "2610d4f587bea6eeca433de46608566a30c3ec25ddda87c50dffdce41bc9245d",
            "EnemyInfo_Soldier_Kaiserpmc_AR" to
                "3d8e37c87eef432084217a26927e3ab4be8714e361457e1614abda168fde2bf4",
            "EnemyInfo_Soldier_Kaiserpmc_SG" to
                "6d4ab30f93ba122c85c983925c736fcd293d0d2481fdacd5e731c53df5fb748b",
            "EnemyInfo_Soldier_Kaiserpmc_SR" to
                "0e7c96e0cac24f22e38aa0609a00324806ebc9098a5d3bb5ae54d60a1c678e9c",
            "EnemyInfo_Soldier_OnsenDev_GL" to
                "9426b533751004c62b29e87cf54fab136a77c3dc504d5a271f011a68e4d6b03f",
            "EnemyInfo_Soldier_OnsenDev_RL" to
                "58ca70ecc7373f2720c0214408db7925111741dbfa14c4af3f256997c5dceae0",
            "EnemyInfo_Soldier_OnsenDev_SG" to
                "f7c9fdc5fdf151f2a8078ae1f11efca5c05454d78271985596260fa129820d00",
            "EnemyInfo_Soldier_RedHelmet_AR" to
                "a8317ac0ea69c5586390beb4f86cc3c0de3d0cadc7d57891b4dd188041cc3e47",
            "EnemyInfo_Soldier_RedHelmet_SG" to
                "6f0725363b788177378335c6b5ed389c96e46aa7308a680e8d9cc3ebc928f067",
            "EnemyInfo_Soldier_RedHelmet_SR" to
                "a09183e3b58149d93815f6ee07da4928f43c1f28879d4cbd8818186b0367eb31",
            "EnemyInfo_Soldier_RedWinterYoheki_AR" to
                "85e1d826c107565adceb6a7a4569b8e7a55cddfb3e376ee46d28e7becac20c04",
            "EnemyInfo_Soldier_RedWinterYoheki_SG" to
                "ebd4ed5ac5af19302a8310f1dae5f20a2cb1d74ab5726020968fc9ea157b38f1",
            "EnemyInfo_Soldier_RedWinterYoheki_SR" to
                "4ca2daa61a53e962e6faade8c3bc82647f1857f2c31caf6b8d390360f57fb987",
            "EnemyInfo_Soldier_YohekiPink_AR" to
                "a88b7fd840db85a0013aaa53e0fd2a2c00f45ca5f9c8283aa1d362cf2c71173e",
            "EnemyInfo_Soldier_YohekiPink_MG" to
                "7f2b2113b6cb47e6ad4d36154a1b640dd7555262b6a1035c71114562be623acf",
            "EnemyInfo_Soldier_YohekiPink_SMG" to
                "40e76ceb2a914cefe8a178f9643a190382b246a4638e6b5da78bedf90ec018ae",
            "EnemyInfo_Soldier_Yoheki_AR" to
                "f8fc1fd351ec77eb15da56cc5f966a7cdea46440beeb8c9275538a31309d9319",
            "EnemyInfo_Soldier_Yoheki_SG" to
                "86d7feca1ca9060773f6ef2f873d59002c6c567177118b64219f40f889e607b3",
            "EnemyInfo_Soldier_Yoheki_SR" to
                "d08fadb0480e79ba1770c6a67748109770f0660913a59fb0a5773b4fdfe97fc6",
            "EnemyInfo_Sumire_SG" to
                "1e8b34e195cf2eba0052146d5f8e832aa119ee81d67311167c3eb9839189a721",
            "EnemyInfo_Sweeper_Decagram_Taser_Black" to
                "cd0b72b795753aa2bce4a20dd15c2dfedea0364d1b27e0f0f7fe4d0073870d7e",
            "EnemyInfo_Sweeper_Decagram_Taser_White" to
                "b9ca0ff3cf0d935dd65d1d229e3dc46b43f970a92aa376d5244afa4f3bbb5fbb",
            "EnemyInfo_Sweeper_Decagram_Taser_Yellow" to
                "f06ecb651fb08ae43339fcb59b1c21725ea4227cdc5d23765373686448666ddc",
            "EnemyInfo_Sweeper_LightArmor_Taser_Brown" to
                "108b0d08ddf11a910cd3a264c97bb1cbecb1458b119cf1e6e2998d068b3514d1",
            "EnemyInfo_Sweeper_LightArmor_Taser_Green" to
                "1214b86a0cc100ec92a5ed94ed749df070c2f703636654465efd3cd6e4d1e142",
            "EnemyInfo_Sweeper_LightArmor_Taser_White" to
                "3a951823667460227de24cc8991750e75e2ec5d77b99c8271a9a29d4a63e588d",
            "EnemyInfo_Sweeper_Neon_Taser_Blue" to
                "e8dbb1841de164cef25de05de5c8c783c73ada6cf2ecbfb078e423b030c03f97",
            "EnemyInfo_Sweeper_Neon_Taser_Red" to
                "80c01f728406ab6cde649bad33a947a1c559c11ba4acd0013f48c6006e1d927a",
            "EnemyInfo_Sweeper_Neon_Taser_Yellow" to
                "3e6393159bbd71f4adc47ababb7aeed47b5f579b22595f443432059d4ccd4110",
            "EnemyInfo_Sweeper_Unarmed_Taser_Blue" to
                "8fba25a06c50988a49bca459091a2599ee8ba95f7130b199adcb8fee3756e9dd",
            "EnemyInfo_Sweeper_Unarmed_Taser_DarkBlue" to
                "c8acf8a2b2c4dd5c281581d9eb5bd7b212ab0880a86e6e40fc55e0cc9a49582e",
            "EnemyInfo_Sweeper_Unarmed_Taser_White" to
                "7b3a77899b1ed25b43ee251101c4add10eef4e1bb83aad302afc57a8a0d36965",
            "EnemyInfo_Terror_Barbara_Yustina_MG" to
                "016fa27995e80dbffe7fb39c72d7bb14cd232ffc9830895285ad4dd2b4558cc5",
            "EnemyInfo_Terror_Droid_Mimesis_AR" to
                "5344252bc971cd52cec0201386bc345246fba54d60c26daa6c7f5074a6b640db",
            "EnemyInfo_Terror_Droid_Mimesis_RL" to
                "1dc21708a59b742e29657fa98f5404dcf46651e0d94de2fc25f113a351cc17f2",
            "EnemyInfo_Terror_Droid_Mimesis_Shield" to
                "4bb184e241dd8a3ec45bdb9b35c8599d3a2e1248f88bae864759a139a47425d3",
            "EnemyInfo_Terror_GasMask_Arius_GL" to
                "127d7a93e6b12df2691455275143e7c436efdd64c9a3d3fc54582d2d68eded12",
            "EnemyInfo_Terror_GasMask_Arius_HMG" to
                "e547edce26140f9cb860cf71aa12b7d31fc583516805da38eb32ed442e56fd8b",
            "EnemyInfo_Terror_GasMask_Arius_SMG" to
                "8ab66b45686ed72425e2229cb454095534580868be0c871c515a0c737ba0249e",
            "EnemyInfo_Terror_KumabotPapa_Slumpia_SG" to
                "e12da3a34f0abadd8624f7631f76b0cc716101d061a62958d93affe587edde82",
            "EnemyInfo_Terror_Nun_Yustina_AR" to
                "bc85b1b6564cc452b8f30fcf6cd10acdf2b68547846016f461fbe7deab6850e2",
            "EnemyInfo_Terror_Nun_Yustina_SMG" to
                "47411a823b76ab1177164bdfaa7b7be43873dfbcae3e51f7d5dfedd2293c158f",
            "EnemyInfo_Terror_Nun_Yustina_SR" to
                "3d42769874486eff32b76676043c6241877b37d8bf24211d8bc571494ea57972",
            "EnemyInfo_Terror_PowerLoader_NoGroup_Vulcan" to
                "68bb552137fff7a74f91beb866f99393221b90d7f761f6413aeaf089a5b8e293",
            "EnemyInfo_Terror_Usagibot_Slumpia_AR" to
                "7ea69e377a8c3de8740798aacb58d559e20cd92d16e5842edd21869d19c8bd16",
            "EnemyInfo_Terror_YustinaSwim_AR" to
                "453d4adbfdbd5e98d1c5b94211a045436c74cf488df72456b6d219db7a09a6b9",
            "EnemyInfo_Terror_YustinaSwim_FT" to
                "54afebfad513c5458fa0d5e795ba54b72ee3c167c21adb020a32671468a9e5ac",
            "EnemyInfo_Terror_YustinaSwim_SR" to
                "f462e21c20732f6c5433302ca2434b4019f783e55cdaa677b5d85741ff9aa349",
            "EnemyInfo_Tomoe_SR" to
                "45cbe234162ff3b0c86408f7da18c01c5dc7cd59e8de3dfb961405685fdecac4",
            "EnemyInfo_Totem01_Valkyrie" to
                "6873253be137a1d06eeb96cf2a68bff3e7612db732b23ad6f18b75edd955cf07",
            "EnemyInfo_Totem02_Valkyrie" to
                "a794904b7faf114e89b554176ba9dcf4e44e2c1d7de5cfbf8499db5cca2e3fdf",
            "EnemyInfo_Totem03_TimeAttack" to
                "bda454656c40be7399589a0a21f0e33dafde422977d47fd624bdd9dd89f95bc5",
            "EnemyInfo_Trident_Odysseia_AR" to
                "567b42d49cb2c82300707720518f24748922ae9b2400e90733becd4c9bbb3a0c",
            "EnemyInfo_Trident_Odysseia_SMG" to
                "e6ca59a843d00863f8524bfe655a0b4cbcf817964dd0001aa586b30347d036d5",
            "EnemyInfo_Trident_Odysseia_SR" to
                "6035c76c6d9cadfecbc1937f5d41f5d227aa37ee818ee23e07169e38f004ae63",
            "EnemyInfo_Tsubaki_SMG" to
                "6f1e0c282a6814fffc931963b22132c3b50598f7cfb662cd8b99ca59dc359ba6",
            "EnemyInfo_Tsurugi_SG" to
                "d8e3a2a5932d21e8d31ad691cf9fee7f066bdc61b602e5becf4bc6274f75d20f",
            "EnemyInfo_Usagibot_Slumpia_AR" to
                "b78fac9db1f6dfcdce3002173b9fe1616d6fe1813748d6e0c00711a3842eccb2",
            "EnemyInfo_Wakamo_SR" to
                "83e71a0632047087d1c21123f5225f9896782f11e10f8b8a063f8222123faad6",
            "EnemyInfo_WhiteRabbit_Millennium_Cat" to
                "169b91f691224175a53db9bddbd37765b18ceafaf7aff52d8384fa2d7be0eab7",
            "EnemyInfo_WhiteRabbit_Millennium_MG" to
                "57bb576ced0e8ef9fb4453bea913b48ecb55a7c947aa2156508b2f8c1ae8787c",
            "EnemyInfo_YukataHanya_StreetGhostes_SR" to
                "3d5bed767c3d0fc9ba9714316c55a87fe702bf39887dd9da9a534629ac819f18",
            "EnemyInfo_Yukata_StreetGhostes_MG" to
                "a88d995dfe5a8b0bb7a7af30862d2dfadb852e65f56f14bf7e295a55770556ee",
            "EnemyInfo_Yukata_StreetGhostes_RL" to
                "df12be66da642c4767625de1fb0974d1f3bc5004647680efae75a9beb870af1a",
            "EnemyInfo_Yukata_StreetGhostes_SG" to
                "12c0e9a291f50a620cac9a2024a0356fa0d058eb8051d106713dd78a9c3b7496",
            "EnemyInfo_Yuuka_SMG" to
                "b48d46b584ef26f4268364323a0fcab1c887841cce4c4ea4ccce219e149883b9",
            "EnemyInfo_Yuzu_GL" to
                "d09c8dad9993f47527b002193447987e74b6f8042a4b2eda39822134510cc165",
            "EnemyInfo_Zunko_AR" to
                "6d7ede14edf721738381cd9901ee52e217b0a89c823ccda7b0ca7f78592bbb2f",
            "EnemyInfo_reizyo" to
                "5ae5856563f8dbf58e13fc54e6aca128558892200703c556ec667dbc0f6e9a07",
        )
}
