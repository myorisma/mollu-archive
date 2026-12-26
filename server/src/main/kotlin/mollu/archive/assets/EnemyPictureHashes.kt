package mollu.archive.assets

/**
 * The SHA-256 of each enemy picture (spec 11.1 "Exception: enemy pictures"), by the file's name, which
 * is SchaleDB's icon code. Only the pictures on the list the user approved: 8 enemies of events 864 to
 * 866, not out in Korea yet, have no pin.
 */
object EnemyPictureHashes {
    val ICON: Map<String, String> =
        mapOf(
            "EnemyInfo_AEV_Yoheki_Vulcan" to
                "6ae3e40812c4b5f0656e05e9bd67d3b615b80640c938db8f5e1fa160a5715fca",
            "EnemyInfo_Akane_HG" to
                "c613f0bf170cc9df1e29a7e3efbe9616b30624a42313005827b5200dfe0cd079",
            "EnemyInfo_Akari_AR" to
                "dfc2bba289076836d820febdd7686d4e59350e2152fcacaefbef1d9abc96ee51",
            "EnemyInfo_Amas_Millenium_AR" to
                "0d7142839ac5079e8cd6d1824048c8a837ecb5313ce071fdf105d753906bacc3",
            "EnemyInfo_Amas_Millenium_SMG" to
                "33bed5ff0893e43690e4307a0f7f46cce76ce980c0eabe70c571368deb9d982d",
            "EnemyInfo_Amas_Millenium_Vulcan" to
                "f8185c8879ca5d92c425a209947afd6489832395aa54e7742a89aacbc9f46d80",
            "EnemyInfo_Ambrosius_Communio" to
                "e983bfe442a5ac245c51071e0ec786b3b079480916bc87012006f2032ac3c1f6",
            "EnemyInfo_Aparche_Blackmarket_Vulcan" to
                "b1d7ac17a9ea00c7b5d694b0e27513732e6634f8f9207b4d5c202aec547c3598",
            "EnemyInfo_Aris_RG" to
                "b13944b9e21d1a35dd4a85539846c562fd8dc3462e44e856d3125540444a5293",
            "EnemyInfo_ArmoredCar_Wakamo_MG" to
                "421cc6d33303a95c01a127d8678feb947d631997faea232204cbe6b9afe30bfe",
            "EnemyInfo_Aru_SR" to
                "629cacfdeead3ca92396002f80a5c336921bc19ab125aeb51d4cb3e961b662e5",
            "EnemyInfo_Asuna_AR" to
                "7049d16acccd89d435b7c9f21d454971678f12af105fc509b34f0e0dad7734dc",
            "EnemyInfo_AttendantBoss_Highlander_HG" to
                "05e5f5c3a98bc261526d91f3dde5dcd27c1458246bbaf4fbdc0a410457208b09",
            "EnemyInfo_Attendant_Highlander_HG" to
                "76ffb327fe323ad05557bc94cc6129506a9524c58d70c99025ba323be5588958",
            "EnemyInfo_Attendant_Highlander_MG" to
                "7af1d88e280b727b1c2f2c0d12adcd3732f384a38ab1e7f351451d812325cadb",
            "EnemyInfo_Attendant_Highlander_SG" to
                "fb49ee1a099a29d00dc786acfbf61e6ed3a101eb4e30257b0be0c9d910c8f942",
            "EnemyInfo_Avantgardekun_Millenium_AR" to
                "a08911fb0b73567d3e37ec6783350b2fc412123c52718236cf768bb0571e1edd",
            "EnemyInfo_Balltank_Millenium_Vulcan" to
                "4c5e467274f96673ffcddc088aba330f3d7720f9245c83b45b29e9d244860b49",
            "EnemyInfo_Behemoth_Pan-Pan" to
                "4eb87a9167f300fbe113343c06eb694151cf2fe57a425c24a868f4538c603bbb",
            "EnemyInfo_Boxcat_LightArmor" to
                "ca14c52db22f3b1fdd2c443bfdc007ba2562d052804c4e3e6ee6029c5322acf4",
            "EnemyInfo_Boxcat_Terror" to
                "13e31dfeca9cc8a04adc6fc0e97bff1337241a8fc288f67c78074c26adf27a2c",
            "EnemyInfo_BunnyGirl_Gamble_AR" to
                "6b86d748b027b5fdc414da994c4ec41074130cf2aed83ca1ddb5e7f6fd1df4d3",
            "EnemyInfo_BunnyGirl_Gamble_SG" to
                "eb62994aaf00273299c66b0788002bcec941b65473e24baba2ef63a020e433e3",
            "EnemyInfo_BunnyGirl_Gamble_SR" to
                "6765b3dbe991ef8c5939e664f19ce98e3b0cb341adc258970c26bb18d3ed69e4",
            "EnemyInfo_CH0058_AR" to
                "74e0585f064d7e579b3830dadc75ef6c2d7beb7577ce795c02173a05aacc2c14",
            "EnemyInfo_CH0066" to
                "3acf524b68a10d49366149a09104e61ad2196abf4d54ead30de4fc492feff869",
            "EnemyInfo_CH0071" to
                "6ad65c7aa876645a3854f4d5c6ee139c150c607728a11805e9756b98e726b793",
            "EnemyInfo_CH0077" to
                "26c6f87f8044e0adce35e5baddcaa0960b05d0d5d555f1593627d17446787067",
            "EnemyInfo_CH0079" to
                "e3ae5dc6b20477a36189a1a63c5bbbb1531b6de8c925bb53bdef6954fe2fb04d",
            "EnemyInfo_CH0082" to
                "9509c3010f1086747c8daa7203d132da7b03987ad2ad1b2940a3976992721260",
            "EnemyInfo_CH0089" to
                "718c94d76c4fc442fbcb2bae5b993101fbe709f896dfb9fcd60a985eef9e946a",
            "EnemyInfo_CH0095" to
                "29926053c33032c5a46fd770c9a84c40e34979abd03e71017fe4ff4ca8aa718f",
            "EnemyInfo_CH0110" to
                "98ec79ee7f18ca17cc8d5cc47d15ea977684aec4b928e854682f70078e4bd977",
            "EnemyInfo_CH0124" to
                "2e7129d2fded451357bca37a13d13d0661aa96332d5736d15ea41302fea82fc9",
            "EnemyInfo_CH0135" to
                "8ac1c462e30201619f31e0622a9c0d0884311c9c60576f9b18fbfff7de3a67e1",
            "EnemyInfo_CH0137" to
                "4f3a01be8d31e6f1a3243dadca7551a9b9109e9199bdca12a39dbbcf31a1d331",
            "EnemyInfo_CH0138" to
                "dbda89f7b2f142fe0a8a257ec0a7a02ca42871d6af35ebe505593fb0c00d61cc",
            "EnemyInfo_CH0139" to
                "5418b0dfac570ba460aa1f19d3120df618a5167dac74ed8a7d615d23c23e874d",
            "EnemyInfo_CH0155_SMG" to
                "49473b5716028fd5266fb2b7fe6a3344f4bab823c7d6dc3ec46589cf7c8abf49",
            "EnemyInfo_CH0156_HG" to
                "b141b46340d8a915ebcc2b673aaab636b51d9c06279d09f1e080db6d144ca233",
            "EnemyInfo_CH0159" to
                "3b835410bd0bf6057cfb13df3e57af7f22439ff0d8056a5a36aa7d45a57dd5cd",
            "EnemyInfo_CH0160_AR" to
                "03c77448b9d40e4e0c364bf2c7581dcfddd34f9de8e0a01772d450c8d2603801",
            "EnemyInfo_CH0166" to
                "511987f0cb504c70ef0fdfc47f2f3f4921cdf1361fc6c35fe29d90524b987674",
            "EnemyInfo_CH0171_Enemy" to
                "bdcf1070fe0699cf375d69840b4ed919fdb6c0d6a84963e80f2403e6bf2b4dea",
            "EnemyInfo_CH0172" to
                "fe8a470cee04c2df03e03e9a3aeb7b01946f61d9edf874ea4d2f475417404948",
            "EnemyInfo_CH0172_Enemy" to
                "35a621dd097e35430f87601cbdf6c5c736e20395645f1fe44879767dd8f2309f",
            "EnemyInfo_CH0173" to
                "e7fd0047f887a3002613b189cd08b2751fad7637d397ecd5a8d1d50c4810909a",
            "EnemyInfo_CH0173_Enemy" to
                "2e7f000a7ce27a57b35727af0372ab66a4141a2ca27b08942f14384173ebf205",
            "EnemyInfo_CH0174" to
                "0f053ed747de4b24114519ec5d433e52f51e6256c5890125dc6d61b766b37175",
            "EnemyInfo_CH0174_Enemy" to
                "9575a786937e75f103a4ac8697cf2b032e9fb84b8a20e50e2d39ce05d84b4bbc",
            "EnemyInfo_CH0198" to
                "88cd9595c5cb297cafc5fbaa1f0df18234e2a62171fe327eac1a030b604786d5",
            "EnemyInfo_CH0200" to
                "ec8769e24063c4e8ead00f56a798d76f04edd37386d4131428bf193b91b577f9",
            "EnemyInfo_CH0203" to
                "27689ba6f971a281b24ec7bf834f9eedaa100f0d943c26d7fb2f3b37dcf17fe0",
            "EnemyInfo_CH0204" to
                "2a8f3474cc6edb88d0cb576fcb33cb9fa705acbfbac58d4c5c6675a10d40b63c",
            "EnemyInfo_CH0205" to
                "cd36ecdd68af21c92947edb0a3fd57f0748b55d3594758da897a61fdca9fe6e1",
            "EnemyInfo_CH0210" to
                "ab99272e0786d1619e07a02ed762e5a8eb14e0e3b1437011e85185a6e3e3c3bb",
            "EnemyInfo_CH0211" to
                "51fd199ce77ff1c061811937b8e8da2b765f745deec007ea11a2db9f1051466b",
            "EnemyInfo_CH0213_Enemy" to
                "a6aa130c1571d166a221172c4a4835bbe350886c41f79dc6d4155cfe372d6cf6",
            "EnemyInfo_CH0214" to
                "02881ae28b127d9af2525239a48e92dac5689ad17920bb8c5a6b55d7d048cc8e",
            "EnemyInfo_CH0215" to
                "f84f0faeee024c2c9d534558e68a4aecaf789cb350363e16d16288d266ffc951",
            "EnemyInfo_CH0217" to
                "0293ebe8d815a80e60ba99c084f06cd17a947758d4566c40a7a0ceb68f05b6ca",
            "EnemyInfo_CH0218" to
                "5000cab21caf603e1a84c41e7b268ced3a78f227dd4b26fa23e197ed5ea7db92",
            "EnemyInfo_CH0220" to
                "df2c7b13317bf011824e380e9995d65b6f55b7b8df48b48270329cd6ca69954e",
            "EnemyInfo_CH0228" to
                "c75fa5a2cd805597172e21b9a1254d9153c50566d7ca10f8662a583c079ed3a4",
            "EnemyInfo_CH0229" to
                "6bf8aecda191a21db011eb19f9ff089a820a52f89707f48477d580e5138f5ecc",
            "EnemyInfo_CH0232" to
                "b5ec9dba165189272839311331df59609572b1cc913efdd189e826939231d231",
            "EnemyInfo_CH0233" to
                "2e8f1a8c0e25f3c6edf35cec0c080cfcbbac29f37fa35e50516d168bf4ce485f",
            "EnemyInfo_CH0239" to
                "1622005e9cad1401b505bb6c0f0811f201e0f1c5872c70413b4ed0def49935f3",
            "EnemyInfo_CH0240" to
                "7760202118c1b1871464a4fc88095823c28a0efc2cf10f33a4fd8812412e6b62",
            "EnemyInfo_CH0242" to
                "d36229579a13e130ac509a274c40cc086d03221afe4f9ec99764185a805d73cd",
            "EnemyInfo_CH0243" to
                "a754d9d3d89da110f85f6390e8aee6c75591d3fe47158c5f7cc0dddd4407540f",
            "EnemyInfo_CH0245" to
                "e01e4cc31bd7c113239fcccf94789363cfeaa1427cb9fb21d8282fe274ae8c07",
            "EnemyInfo_CH0246" to
                "d6861e1b32b8c43e352a5b0fb061b62ba05168f8f49c452a9c290b0d58cbb448",
            "EnemyInfo_CH0247" to
                "edeaba87b23e11bf867366b409359a0077f8c7300f62cf05c233baaea66f8e5d",
            "EnemyInfo_CH0250" to
                "b09260d9c646fac63d235fbd3eeee8b2cbba67cb67d44f3fa49a85b24c2775ef",
            "EnemyInfo_CH0251" to
                "fbe123a2f1370c208985a9b6d0c22aec5e08877e6901f8327687097dafd6752e",
            "EnemyInfo_CH0255" to
                "205f226a4e0cb82a180cd466a07af0b06d9a05e3728075a9188786fb67d194f5",
            "EnemyInfo_CH0259" to
                "d914c4b436f3a1cf6ce4faaa564663f18ca7a08d45e34c1ff18d4e4b73c57d4d",
            "EnemyInfo_CH0260" to
                "2d311ffabb49bcde61c0b42d7d6a0bdd2b180a157c749ce2117a56434dcaca8e",
            "EnemyInfo_CH0261" to
                "a4473b37b6b7d103caaf5f78487981215ce895d2de962e4d6061ab64d46a8b8b",
            "EnemyInfo_CH0262" to
                "444e61da1778fda27f783d18badb364f1c5dcda4404901905808881283d04f61",
            "EnemyInfo_CH0264" to
                "edfbb7d8a79473f168e7879ea1835dd83b4ff52e573a991fc1c13893913cbba4",
            "EnemyInfo_CH0265_Enemy" to
                "e1508f7c5b699658b86e4ac7cf02f52a7e1690572e9d415e006fcbb00d6abb3f",
            "EnemyInfo_CH0266" to
                "57691f70ba1722cf38c2a2faf1163717bfaf2d51c0366100870299af400d291d",
            "EnemyInfo_CH0267" to
                "e5fca4d76753eea019f593a7c243b83a856321fc6849cfe6fc4c1fae511e9979",
            "EnemyInfo_CH0269" to
                "9413df04ce4f6d4bfabebf9c68ccc61cd14e34f035555c36d61ee2720d7a85c2",
            "EnemyInfo_CH0270" to
                "aee909a152105a52f08661cd9c76d8a51c8c4448d95b5626063953090ffa4541",
            "EnemyInfo_CH0271" to
                "9499d3ac161d49d3a9e57a000b3c1a293d13a713dbf97f99b7a594fe5c1da3f6",
            "EnemyInfo_CH0273" to
                "f4d50dc02c93702a6637eec49447d8742ba4679de63fb38f18536b7565ed8903",
            "EnemyInfo_CH0274" to
                "47cb85fd1809abf80a8a0d0c5f957d806d629ebdf76814813118fc3a27592355",
            "EnemyInfo_CH0275" to
                "e77efd8975c0ee97900eb31bb0975aa1c0d1e3831f281c92dff10ef35828d0c9",
            "EnemyInfo_CH0284" to
                "f6cd5d0fde336e2b89a36e27aaebc0205f6dd181ca0f7ca828dbf0ab97b9f308",
            "EnemyInfo_CH0285" to
                "d9c7db20fbe9213a5184ae1c8d6f50608d5f2d3da69f1ad4455499568f1e17d3",
            "EnemyInfo_CH0286" to
                "e75e7757fdb79b00b242516f3344beac755888c13324c0656584e41c856a01da",
            "EnemyInfo_CH0287" to
                "040e9fcb7c441c090a7578fd5a39382f2637037fe3f7432c831ba7b8ac769c98",
            "EnemyInfo_CH0288" to
                "a71cd6f0ed167828f80a208f4f6d4da4b73ac16e5a0f50532e3d0b9b0fc1b96c",
            "EnemyInfo_CH0296" to
                "3ca2c974686a67466e938e32c9d0939f6842b6a209f8e8161a2f756c2332060b",
            "EnemyInfo_CH0297" to
                "dd6454d0d9fe1a39e666c4c2e3003f52f4903073b8270e42ab3195e0e2c8242d",
            "EnemyInfo_CH0300" to
                "21e589b2a50cae1e91d2bcb4554a262948b6f1f69e785e359f227d799f67d966",
            "EnemyInfo_CH0301" to
                "30bd10dbffaeb5f198779d56c05c9d2eaa10594aee2e708705bf80c8d7d6b1c3",
            "EnemyInfo_CH0302" to
                "4a4b9fbd9a416652cd71ecb4913e5790e37eeb94ffa5c1816e46fe2328b6d1e6",
            "EnemyInfo_CH0304" to
                "3993e209e046ea4b5de5972ed857d95382a2eefe0004aa0c0bf0ca14f0ea8821",
            "EnemyInfo_CH0305" to
                "4badc1b60b5574d79f74074cf6c9fc0532ce257bbdc53dab244c595cd2c62d20",
            "EnemyInfo_CH0306" to
                "ad581714363063e6219ea5b91b07a61d07de4af11cd13481e374bcb53d4471f1",
            "EnemyInfo_CH0317" to
                "5cdda6f707e8829297445131d20bd0aaa1d04fc0ded1792a9a29842b7c3dbef8",
            "EnemyInfo_CH0318" to
                "073f54f28fdf7de7005a74f77e83b8a3c297443a2e1fba099ce480570ee31219",
            "EnemyInfo_CH0320" to
                "bf93cecd95b7cd4a3cabad8df0eca7ccf3a1a135fa44e18de8a04ac3e3c21730",
            "EnemyInfo_CH0321" to
                "4c8a72f04a875b393bd2e841d68d0342261e8e6b6a51b10ff78b9798e304fcf6",
            "EnemyInfo_CH0325" to
                "8ac7c4ee027c99e896f5ed9cc5dbd9f27efb5f5b65ec6316aa7aaeefe0a13a8a",
            "EnemyInfo_CH0326" to
                "53845f4e5a16b6e2d96bfaec19115716d7ac43585b21cccb466adc4e95f8c515",
            "EnemyInfo_CH0331" to
                "7b0cce8ba8af53d856cd94dca13e16c991404f4f0bbddb767a8e96cd208cb20c",
            "EnemyInfo_CH0333" to
                "253925f84bdf5fb14389459bfa209b844fa35b018c07950f528d5ba0a446f21d",
            "EnemyInfo_CH0334" to
                "88384189fde31cf80b67aca44b94edbf8f5fbca55837557a5eaf9dab44e2ae6c",
            "EnemyInfo_CH0335" to
                "f38cd3e9828e7b5eaaf8ca70ef3823673c826f8255fcb674f45c64a08f586b13",
            "EnemyInfo_CH0336" to
                "07e9144773cd057d7020cf96957edde17afeec83b12600db65981df49fffeafb",
            "EnemyInfo_CH0337" to
                "9ae268a404a9f80b5df0064c506a2bbf1b20980356eb71c04ff1978ef733e0f3",
            "EnemyInfo_CH0355_01" to
                "91da882d7e90010621cdb28cb9205d208af97b6e41864e850751d8cf07cf04c0",
            "EnemyInfo_CH0355_02" to
                "60cd7f8356d6d962c350505604d4ad866e8f6e5ae625b46082fd0a6317add1cd",
            "EnemyInfo_CH0356" to
                "dd05c7ef692cbc8c0658ed361dd52785a7df6a627466ca75927e9579fc5b3c84",
            "EnemyInfo_CH0368" to
                "a5c092fbaef0cdd08fc57154e7c642837d7f96f900783fdff02d8c8e194d8606",
            "EnemyInfo_CH0369" to
                "d447f3a2d09402ab143650a7274cf7748412f4282e581499323a6d14c397356c",
            "EnemyInfo_CH9996" to
                "067e1edcba058e73cde9ba99bf457d306eaf2a149c0f0a85119f13d8ae15be1f",
            "EnemyInfo_CH9997" to
                "29503636e28e2101750b5c6be4eb0402fc5842bf2eb599d5684e99c96619f082",
            "EnemyInfo_CH9998" to
                "2f999985bb676cf3393a801ec736231cf323b0180d91d76fcc3eb4aed6f46630",
            "EnemyInfo_Cherino_HG" to
                "73a2242461159bc4f3f9cb03099735fea7fea1b6843aa752cacee5ceb6407941",
            "EnemyInfo_Cook_GenbuStore_AR" to
                "1f29d7b292209fb704fcb8cb9d122b78cc368e3b49e77163663c6c3c886df3b4",
            "EnemyInfo_Cook_GenbuStore_MG" to
                "4aa3658bfbddb1fde7b146c58f09434c0ce092ed6d8c429832d27084a22b88d7",
            "EnemyInfo_Cook_GenbuStore_MG_Bottle" to
                "8d2159a40fb7739393d4c128a515951da7f6ed620496b416e3ba579d1f78bd9b",
            "EnemyInfo_Cook_GenbuStore_SG" to
                "caf0b3fc2ab671c02101f5416623c64b7888b35f4cf873baf380c00984cffed6",
            "EnemyInfo_Crusader_Kaiserpmc_Cannon" to
                "54e407109ab8352f9257631aeb0c907ec6954ba18d96c5d539185e3e198b41a4",
            "EnemyInfo_DroidThin_Hippie_AR" to
                "faac7f5132e350fb1fd7596bdecf366799a6fb9508e77d6a7bbdc05763b4cfbb",
            "EnemyInfo_DroidThin_Hippie_HG" to
                "40e62399dd48bd0098b15097ecd87987ca3c9bdab1274141b2686e638dbb10a4",
            "EnemyInfo_DroidThin_Hippie_SR" to
                "b10b247c9975227d6bfaa0edba551bd5c6b02ddb757420f3b5a6160b03959a6c",
            "EnemyInfo_Droid_Blackmarket_AR" to
                "a76cc8e2411bd6b21d84ea4e276319cc8d7f05f03ee1a702fb68dc58b2d2a142",
            "EnemyInfo_Droid_Blackmarket_RL" to
                "94f6639c7f8bf50b3a048e1247e0f108512cbe94e00933e2b650cda5aaa44218",
            "EnemyInfo_Droid_Blackmarket_SMG" to
                "455c09733d41a229122e65e3f73fd7ab41a841842e44d38eccee71124bb7809a",
            "EnemyInfo_Droid_Decagram_AR" to
                "83574da06003833323caf1e005ba2c61efab8d7c727f37f162adcc9f3513a263",
            "EnemyInfo_Droid_HelmetBoss_SMG" to
                "a8e51db1da4f2e7e9d299c9d1ebd10b705a0d5f3a666701e52fc43ef5d7b9dda",
            "EnemyInfo_Droid_Helmet_AR" to
                "85ac18c09dcf3b4b7bb48a718b99222091ff9bd98a1a6442bf6d0b78e662eef6",
            "EnemyInfo_Droid_Helmet_RL" to
                "039d470a80168c7faa6aba968efb35f0f261939a5f3eda8108c3e27a4c04ede3",
            "EnemyInfo_Droid_Helmet_SMG" to
                "19eac7e0a2a2f74e01858488d0a31de41eb3fb80281983d59754ecd31d4cb210",
            "EnemyInfo_Droid_Kaiserpmc_AR" to
                "f63274b1fc72bc6be2e52e693dff310782c12e14f552e10523c62faad32fdd2e",
            "EnemyInfo_Droid_Kaiserpmc_RL" to
                "0075690751c7da976d022a0beff0beea9c5c6acfae33eed93a33f3ca8badf611",
            "EnemyInfo_Droid_Kaiserpmc_SMG" to
                "3becd858bd7308742998ae208a4303eeb2384b3736db4119c207751f1c2ad4d1",
            "EnemyInfo_Droid_Kurokame_AR" to
                "90dccc0c4a61f7a6a74b6f64f70c3df289037c7d79a7424356659579acea7c6c",
            "EnemyInfo_Droid_Kurokame_RL" to
                "a697ff067d444114578a8882684ea8449b66879916305514a0184d40e62234fd",
            "EnemyInfo_Droid_Yoheki_AR" to
                "c6867b1b218bfc90a7e3018ad3d1b977b963e943cd6ee2f7924c9e44d5bd1e88",
            "EnemyInfo_Droid_Yoheki_RL" to
                "32f813d7d0303ced3164d210479115aa900564a2e725d7063a1640271e7585e0",
            "EnemyInfo_Droid_Yoheki_SMG" to
                "b170867cbeb619eaa2eae31d05beee5d6e10223cac1b3a9d0596769925997519",
            "EnemyInfo_Drone_Blackmarket_Missile" to
                "f1e40dc7f216acff3d7a5f4df15f5d0479cacd4286f4ae52ecf45fd9b66d94c6",
            "EnemyInfo_Drone_Blackmarket_Vulcan" to
                "a1f30809c194cccf464906d2f48904eb214dc940cc65c88591c4306f947f337c",
            "EnemyInfo_Drone_Decagram_Missile" to
                "8f8e89722720255b358e942839b2f46ed114352d27e2aba3a114d62baab6f249",
            "EnemyInfo_Drone_Decagram_Vulcan" to
                "12059af09e6f29da023e8ef6258232a2c0003cad49de1b02a15b760380343aa6",
            "EnemyInfo_Drone_Kaiserpmc_Missile" to
                "5209ed7439671bd80ac4c42722eefb4fcac28d56f9654f4d032136cd253319c3",
            "EnemyInfo_Drone_Kaiserpmc_Vulcan" to
                "ddec027755b6c7361733fc8b8a55fab7bda032505735355936b073f1749da7af",
            "EnemyInfo_Drone_Millenium_Missile" to
                "6a48ea8a11e2f00ec5333c70ee6818657c28da6a518c72ad73a8af3101c53f7e",
            "EnemyInfo_Drone_Millenium_Vulcan" to
                "3810d0dd978c77865d4ee3e9e69e0eee9332b30191c69ba7144288d2bed7a2bd",
            "EnemyInfo_Drone_Yoheki_Missile" to
                "70d187fc23165920126c90e71ab008bc8377bbbc9215e21a08bffe1d76ab11c4",
            "EnemyInfo_Drone_Yoheki_Vulcan" to
                "9c91ef80bb6661c15868979be05caead77a14212a8e58261dd193c7e874683f2",
            "EnemyInfo_EN0007_ORIGINAL" to
                "f691570d020564156f92d99c0a12dc6033836eb84762600014435170814217a1",
            "EnemyInfo_Flavia_YustuinaSwim_RL" to
                "d4208800deb22033df0932983bf2e596b3741f8ab2d552fee87107cf14e374fe",
            "EnemyInfo_FoodTruck_GenbuStore_MG" to
                "0e49cff0003f5967a69834081d475d8241d809686402636456a0521b542dfe81",
            "EnemyInfo_GasMask_Arius_GL" to
                "08747848a7c9844573d5564cd6edfae59ebb17312dbef9597cd871cf5d6c2caf",
            "EnemyInfo_GasMask_Arius_HMG" to
                "603791f6a55bd9c485d5d2cf760d843f0671d666b3e5660c2484949ad1deda4b",
            "EnemyInfo_GasMask_Arius_SMG" to
                "d61a67c1052d9a7fd1123deaf63a8f42767be37879df90f21c10ee8efc29d0c0",
            "EnemyInfo_Goliath_Decagram_Vulcan" to
                "4feea2f939be8f424ac865ebbbc6d010c62df1cb384c9e6f47b4858c110a1812",
            "EnemyInfo_GuardTurret_Kurokame_Grenede" to
                "0fd447c48421adebe7d774a373940c5a4e6c061ec03baa05573232f2b2b6a799",
            "EnemyInfo_Haruka_SG" to
                "f1e1eee6f0fb6f04510209ac214e89bce094c27fd0c3de1f4feb8fd3bbd4ce14",
            "EnemyInfo_Haruna_SR" to
                "927ee3dcd57e2c82f824f064b44eeb63240dbe8e7452bfaa736fa4a6524702d5",
            "EnemyInfo_Hasumi_SR" to
                "3390e3877454387308d6e026da098a24c85f5a82ab57969d6d2f43a5aff0f302",
            "EnemyInfo_HeavyTank01_Helmet_Cannon" to
                "7055c0c7a257c215f6a38b553c75faa846e41ada5d35ac52b91314db28f1c935",
            "EnemyInfo_HeavyTank_Blackmarket_Cannon" to
                "e765c9ba605f81ebeb8aa3a0b6824a5eca4262b68262723c797deef1c3c33594",
            "EnemyInfo_HeavyTank_Blackmarket_Railgun" to
                "243090bfc58263eec067fad880a52bfa101de302f54bf874881fc52befc62157",
            "EnemyInfo_HeavyTank_Decagram_Cannon" to
                "dd52928cc7a81ee547d5c315725d6f3647eb5c5f602f12ba050040da6a005bc1",
            "EnemyInfo_HeavyTank_Decagram_Railgun" to
                "996f3663f737381713c19589702dc59a9bc3d99270301a2fb9588e550961a7e6",
            "EnemyInfo_HeavyTank_Kaiserpmc_Cannon" to
                "ce9e8384da177b8eed1d316e32f47586f2c4a5f59da2cc6809d83069722622c0",
            "EnemyInfo_HeavyTank_Kaiserpmc_Railgun" to
                "c9829ee000ed6047e9d41d3be9d0cf3774eddf7b0ee66b28c533c5a2a8d1916e",
            "EnemyInfo_HeavyTank_Yoheki_Cannon" to
                "89e20f8afca33eab26311c0b210becc2ff9b784a264ce55a632479ca3748cf5e",
            "EnemyInfo_HeavyTank_Yoheki_Railgun" to
                "acf0bf12b3afa241a543caea73b83c969bd4017189160bdff0f16f6bf0b3bf9d",
            "EnemyInfo_Izumi_MG" to
                "960f6a532ad2ac56baa1ef2c1b6c439078f117fd4e654fddc386728871cde733",
            "EnemyInfo_Izuna_SMG" to
                "c710b567d33ffed5964df5bf17dfaa0dd307587fc7d87b992aab2d01608aac53",
            "EnemyInfo_Kaede_HG" to
                "db819126f443d5e10d270f66eee8c210e43e250ba3d02ef242049b97addca21c",
            "EnemyInfo_KaitenFX01_Kaitenranger_AR" to
                "b405c57c3b3a48ae4f775e80bea30e3851eee08530e799c8c101918de2c58ab1",
            "EnemyInfo_KaitenRanger_Black_HG" to
                "93498d540e77e8ce2786c21d1a839aa5b6a1a33fc67b54ac6864a1fc3fc90a2f",
            "EnemyInfo_KaitenRanger_Green_HMG" to
                "20a2f4087c723b67f9382448c0024a16d2da1284103b8978e60af1637f578c1d",
            "EnemyInfo_KaitenRanger_Pink_RL" to
                "29822f9ca8c9bdd1068714c792be42afffbbc4ff2aa7307387335afd0cc4ef19",
            "EnemyInfo_KaitenRanger_Red_AR" to
                "11f6f53159652639e4e7e795a2f6bfba60ee156301387753f92ceefaa5cb7f03",
            "EnemyInfo_KaitenRanger_Yellow_SR" to
                "6f657b3663464914217c229f9cac9800c048cc98760b52192b039a23ad5e986c",
            "EnemyInfo_Kaito_Trinity_HG" to
                "4e4427c86bd3c594249d89090b0b6727f1140757af7c063c0f7bdcee24787283",
            "EnemyInfo_Karin_SR" to
                "4ad37edccf7ede8fbf2d180f97a6ae852011927016cb8b90cdb52d12f54e7fdc",
            "EnemyInfo_Kayoko_HG" to
                "a7d488813a6f136edde7c5d07db128f163acc6fe10b1fe2b9e0d3adc1b54bc55",
            "EnemyInfo_Kether_Decagram_Cannon" to
                "c37ea2f5589b197960a9580ef2b3bf20dc7823dd90b093fd362fe51380160a42",
            "EnemyInfo_Kether_Decagram_EMP" to
                "c8650a0b1abd8c230203b3d8dfbd7b7444884456e23e6b098ba6e5424cce029f",
            "EnemyInfo_Kether_Decagram_Vulcan" to
                "34fbd673097f5d22e157b9315729c46cb5517b2955cb751299990f9697dc69c0",
            "EnemyInfo_Koharu_SR" to
                "0ac9beb36e5d6585683598cda46275dd9e3fcd9d2a689c9b6e24920dfdf7a2bf",
            "EnemyInfo_Komakaze_Helmet_SG" to
                "dbac8973b357efb7da8d9aff38d6aa44cc47f7e5f200d614b8bfe80d33b84cd8",
            "EnemyInfo_KumabotPapa_Slumpia_SG" to
                "9236bb5569fbea90cfff9ef95691f293f6d58ae9b40e391b814287529f3fba5e",
            "EnemyInfo_LadiesBoss_Biker_AR" to
                "25e772704b428323ce34acfbd00aaa760846fa6a447bd104d89774816ffaace3",
            "EnemyInfo_Ladies_Biker_AR" to
                "99f4d848a28df3f6b6705dbda9e966b064bf5ce2b83830e561685faa2d8f2613",
            "EnemyInfo_Ladies_Biker_MG" to
                "b010efcd21a3e2381c3af0093cf09592855cecfc1f6cc4843ac7e57b4301276c",
            "EnemyInfo_Ladies_Biker_SG" to
                "708e7ed53f4214e2d152beb3233544863528394e3b576101688cf6b36ebd6dd4",
            "EnemyInfo_LightTank_Helmet_Vulcan" to
                "cf05cfd87fbe07834f3e37a6fb4695f67fd643dcbf7558a1e153eb571aa72159",
            "EnemyInfo_Mafia_Genryumon_AR" to
                "af60cf2eccb4f92e5aa7a353247cf56374a8efd86abb2ede866dee7a9aa2f4ea",
            "EnemyInfo_Mafia_Genryumon_HG" to
                "a797355e295827512a2156f14d66fbea966d272d7c453e042352e10d96c9f8a7",
            "EnemyInfo_Mafia_Genryumon_MG" to
                "4380a99924009b8be7b38fcd3eb94bbb5e277fb510a636a2e8f83ed9dd269457",
            "EnemyInfo_Maki_MG" to
                "ee6254f1a913f78024bd5f632b16ee75eb35d7011d0b5f0c477482c42f70b055",
            "EnemyInfo_Marina_Original_SMG" to
                "fe169dd9b4e47dbac9760cf76529d7d2704c95cfa3643be73bb785654d915cdb",
            "EnemyInfo_Mashiro_SR" to
                "973545a3793a0bc80d1807c595bb6b439b81860f7fcdd6e20ca04bf579249745",
            "EnemyInfo_Masked_Kyogeki" to
                "496e24140c31684c4d9498ee85927a8be97096ebe943cd4d5f64aa5afa4d6f0e",
            "EnemyInfo_Meca_Crocodile" to
                "df6e5ab655258a1a9c326b5532b2fd612f622e7898f0117b6665b3bab6ba2949",
            "EnemyInfo_Megu_OnsenDev_FT" to
                "00b56d7e2ee7f4d23bfb13928d77030f9f1829feb98d70dd11dfdf0f163f27d4",
            "EnemyInfo_Midori_SR" to
                "2b401ecde5e589c419b46cdee1c0190efcc3c66d3e55beb644578d850b5cb442",
            "EnemyInfo_Mimori_HG" to
                "3daa5ba18aa43cc5ea7fb641c471e33ac534beee3dc92f08735c5b4a5984576c",
            "EnemyInfo_Moe" to
                "d90b12bd6f914a0abdb6f239986250e1e6f4bfb4f58449344c48c16ac8eb421c",
            "EnemyInfo_Momiji_default" to
                "46abf71c07b98680e2118a1f44e8d2be468db79656649b5bae78766168ece4d1",
            "EnemyInfo_Momoi_AR" to
                "47b60cdefb5b0041f292458042b540d82f12aff01b4f68d5ac8de034821ac35f",
            "EnemyInfo_Mutsuki_HMG" to
                "b158a921656e2da4cda519cdb544248e62542b7d1133e65053bd0a2d5cd8dafe",
            "EnemyInfo_Neru_SMG" to
                "156bdfeda4fb290f10cd9d98ab85d0acbce1d5a484179d428db28e836809c724",
            "EnemyInfo_Nodoka_Original_SMG" to
                "ea9d44449f67a6185c4907ac9a014e8d6f5a4c339273e7fd76e9e7748c93f9f5",
            "EnemyInfo_OnsenDev_Bomb" to
                "b4f8e879f90589c12601bec0f23e603bfa7bae388f34599a4ce7e9a70d71808f",
            "EnemyInfo_Pina_MG" to
                "7e8673720c72bd5fcc115347b62581081b54634a81b2a05dac647d9c5d875c3e",
            "EnemyInfo_Police_Valkyrie_AR" to
                "8617baff33e1a28e19bfe013780d6460e6c58b7d76873d631e67c3465b2fb91c",
            "EnemyInfo_Police_Valkyrie_SG" to
                "e8f8212d78f1cdd70aaeb2d5d7b5ba08e23b00f846c52c0d06498a4b04671b77",
            "EnemyInfo_Police_Valkyrie_SR" to
                "94d8890a91fda8ee35c4ec6f316b1bbc985cb23f48483bdddbffcafdced6ce4d",
            "EnemyInfo_PowerLoader_Kaiserpmc_Vulcan" to
                "e0127843496caa4cc6129df8d4e37ba8afdd5fe8cc4bbb0d97da887b87880cbc",
            "EnemyInfo_PrefectBrigade_Wildhunt_AR" to
                "46a0f5e0ec85fc8e8b4fdb6f16bf2b251979c8cdc95c0a1a24b410dc8a81a40a",
            "EnemyInfo_PrefectBrigade_Wildhunt_HG" to
                "5729ae9fdd27d70cc50207482fe74f0a22cf2169bfc52077f620aa04e727ef5d",
            "EnemyInfo_PrefectBrigade_Wildhunt_SR" to
                "37865730bbb3f3e1d5edbe77c4279e69262f8ea5076f8f639d28b6f1032d0864",
            "EnemyInfo_RoyalGuard_RedWinterSergeant_AR" to
                "70f2c17d68fd23e56541de7ec54c5a18ea8608daa33eaee9245e9b0aaef1efb4",
            "EnemyInfo_RoyalGuard_RedWinter_AR" to
                "6a65f8f18ee5f843b3560312b77daae28d0c19d6122d6361feaf5f2cf160184f",
            "EnemyInfo_RoyalGuard_RedWinter_GL" to
                "886d84f1b9548802c2d744f4c5289e56e6b7f8f707c471d1f7941f3b886c09fc",
            "EnemyInfo_RoyalGuard_RedWinter_SMG" to
                "8d64521a6d9631418b0210019fd4e47cf2b1733a68b57520fcc8482e05499188",
            "EnemyInfo_Saya_Original" to
                "db1cbf98546fd78cd18b85f1a8d38df42893fc0926d8a9af8e99019a7f20728e",
            "EnemyInfo_SchoolGirlBoss_SukebanSwim_MG" to
                "16f3bb013095622e01c667b5089355dc0f09d28b1ca7a36d60bf7df10f13141b",
            "EnemyInfo_SchoolGirl_SukebanSwim_MG" to
                "9003aebc32b2c03d03e8f94ddae7198dd4d42a91db17abadb28a83dc8a818aa6",
            "EnemyInfo_SchoolGirl_SukebanSwim_SMG" to
                "aae4536281fb929e19fff51d0369fbeda04223253c0dfe445822b5dcea35b1e4",
            "EnemyInfo_SchoolGirl_SukebanSwim_SR" to
                "45ed7483f20a425098be3cf8c5f4e008e07b8fefe3e43143c004fa4ee3c7fae0",
            "EnemyInfo_SchoolGirl_Sukeban_HMG" to
                "4929ce8d13fb7f25090c9c77eeefd6ba6156e0907553295b9fe7b8a5dd617f3d",
            "EnemyInfo_SchoolGirl_Sukeban_SMG" to
                "d193855b0781f6121b737a5c3be1f521c1e139dc642d18e1e08f811101f3a387",
            "EnemyInfo_SchoolGirl_Sukeban_SR" to
                "f9a7b6a9dd4dc4dfa31523688457b69b7fd6797d864db5d9c7262349a9fbcaf2",
            "EnemyInfo_Shigure_Original_GL" to
                "8c458bc9c9dc8019af111221b855adad5fce92b735e42b6fe9943ea5944e73ea",
            "EnemyInfo_Shizuko_HG" to
                "945f693142879af7624ceb07f250354fc349311884497bc259610989ea5ff74f",
            "EnemyInfo_Shun_SR" to
                "fbfefa1b1432db4c039cb4a51ecbec0c0f86c871f385ba1c90db84b7647be727",
            "EnemyInfo_Soldier_Blackmarket_AR" to
                "e4d2ff7d8d2f7a8eee93bdb5435ad9cbdfa7d7e05a19165371e2f35367684e6a",
            "EnemyInfo_Soldier_Blackmarket_RL" to
                "72708948bfeef4148a28019abddd258baf8d79e10d57d4fde29d15308caec145",
            "EnemyInfo_Soldier_Blackmarket_SG" to
                "98a2089eddeb543a02b2a53de7091859f195406a5d238d727662d69341b54de3",
            "EnemyInfo_Soldier_Blackmarket_SR" to
                "2b14da5a15608b23e22efc347a885b2d83ae10452eda16e6cf70afa93fdf553e",
            "EnemyInfo_Soldier_Fuuki_AR" to
                "e5a85036ad06289b359296adeb696aced24696d446862350e18442ed69969bd3",
            "EnemyInfo_Soldier_Fuuki_MG" to
                "7ca7a6d7943387c2f60bdc01e5e90ac5bc23f13a850ea13d2716f2f3e5d9b285",
            "EnemyInfo_Soldier_Fuuki_SG" to
                "2b77a58681ff703a83849015d6cfd9aff93b328949f3fd6aeaedda54e236c606",
            "EnemyInfo_Soldier_Fuuki_SR" to
                "fdb00ac937efc4fcfc7a430b6e1d88ca91ded0c72c7727622bf839858bc72399",
            "EnemyInfo_Soldier_Helmet_AR" to
                "ebf0d04fe4e27422dc189717dc54a3cefe7dde866793a30186bb79d950f2df09",
            "EnemyInfo_Soldier_Helmet_SG" to
                "a503c17e206048586ca7a37536f0cfdd83023edb9ec9f0e8492acd1584049413",
            "EnemyInfo_Soldier_Helmet_SR" to
                "edcddde9ae5467ef56525647f3814c8d34d8dc9be0dbdc84775449fb0b2a9dcf",
            "EnemyInfo_Soldier_Helmet_aranchino_AR" to
                "34b1949fdd5b865a6d69f3dcfc4309c4a1327b164618c4569f244a0cc3a6b83a",
            "EnemyInfo_Soldier_Helmet_aranchino_SG" to
                "7257eb6c87813c8a55ea29a51c58dcee19859c1aeaeb7b45d878b9d05e67ab09",
            "EnemyInfo_Soldier_Helmet_aranchino_SR" to
                "8ffa4bed345622e82784caa4c010a89230a4bb244351fd51b7db9a546e78b1ee",
            "EnemyInfo_Soldier_Kaiserpmc_AR" to
                "48631df1603f785331025d576690d6c60c998bcb3522d057adeb933697072796",
            "EnemyInfo_Soldier_Kaiserpmc_SG" to
                "c962880d6eddb97d34ffc533706a5aca71e4274f5ce84dc8e4d217015b8ce01a",
            "EnemyInfo_Soldier_Kaiserpmc_SR" to
                "36913529cc754dce09f40e40d9466be73e8401db76bd03a635c428ecef5b4999",
            "EnemyInfo_Soldier_OnsenDev_GL" to
                "212e2e6b52e9ef6a4cc4f92f2da781ac39932a75fa010f76f0d75df83c2b98bd",
            "EnemyInfo_Soldier_OnsenDev_RL" to
                "3fb007e1101ff9d0694927ab5c07e947e8b6519c257e523f2b2e6da63a14a2fc",
            "EnemyInfo_Soldier_OnsenDev_SG" to
                "7b8d0169c61ba7d8857304a5226c6e4bacebd0b4b57cf58751baa45ea387d92f",
            "EnemyInfo_Soldier_RedHelmet_AR" to
                "3c7919445720473af80b0bd2985de01e3719ae3e8cc1d2fcc61aeb25f138d2ee",
            "EnemyInfo_Soldier_RedHelmet_SG" to
                "91eab81eaf94a6b83fe5cf8d4fff58269984eee50e168dc34c9efb740abf7d40",
            "EnemyInfo_Soldier_RedHelmet_SR" to
                "22ba5c938362c1db2ec880a23d3a1d253168eb9785a5cbc45aa69b52ede02912",
            "EnemyInfo_Soldier_RedWinterYoheki_AR" to
                "eab836e1f5f42bfe382f93a6b071c74fa7556ad354cebcbf7b0d0099b1dc4bd8",
            "EnemyInfo_Soldier_RedWinterYoheki_SG" to
                "faa326019aef43e7e8e5af805c2244fd40d5444c2e381f840b4563f542fc95f9",
            "EnemyInfo_Soldier_RedWinterYoheki_SR" to
                "515007da652df878b535a3f93595a94643517933cc41fbd6a8e9e2eba4976735",
            "EnemyInfo_Soldier_YohekiPink_AR" to
                "713c01ceaf579f9cd899cac943f076e92053c8a7a9521792d7dd75a19b3d21ce",
            "EnemyInfo_Soldier_YohekiPink_MG" to
                "09eae18bc2d84056660236b72367a584a9876b3aa160b4147ec26ec3d30b5a7b",
            "EnemyInfo_Soldier_YohekiPink_SMG" to
                "2bbc58a3b749319fe6b291e304cd5f1449e396d8aa15867a1e6806dc76e01e64",
            "EnemyInfo_Soldier_Yoheki_AR" to
                "d066f4137b6e8da5ea46b960db023f1f4f5a7bc9c530644370038f986a82b812",
            "EnemyInfo_Soldier_Yoheki_SG" to
                "d9349feb414cc4f1b44edafe6202342c8dabdbba5f3f2919882077d9c2862132",
            "EnemyInfo_Soldier_Yoheki_SR" to
                "491f9b49a5a2f0d8a9582d1e314a58840d02133442ab4f8c90e45daf8b14c622",
            "EnemyInfo_Sumire_SG" to
                "4b393a718086278b108348eb94387041d2487043d53e85c94cbd9962382b38d3",
            "EnemyInfo_Sweeper_Decagram_Taser_Black" to
                "2124d1819be96cc9b0813c4a7b4a95fc6223c36a18cd2f9d51a0a7a1405c3407",
            "EnemyInfo_Sweeper_Decagram_Taser_White" to
                "b7f115c5958b076dd0b645c165340f43a28acb4b50419535e75473fb74d91974",
            "EnemyInfo_Sweeper_Decagram_Taser_Yellow" to
                "fccebd7377693655cb34ae5e46743ea36786cfdf79e477cc5fc23de8ac5cfa7d",
            "EnemyInfo_Sweeper_LightArmor_Taser_Brown" to
                "a77fdf74164104ed6fc06c533469c708724d7ad64098a24277220e34997ec1f2",
            "EnemyInfo_Sweeper_LightArmor_Taser_Green" to
                "014ec337e1774557fa084de69b243dfdd3407632bd84cce01d505565a5e6e7cb",
            "EnemyInfo_Sweeper_LightArmor_Taser_White" to
                "3541fbf70ab03cdba20e79182b65688bdaee4247ea20ea59f11463a8d23beeb4",
            "EnemyInfo_Sweeper_Neon_Taser_Blue" to
                "b0d68e33a510815b4f7d7143fe853dd46abb68022ca7e4e3d8d6699822050987",
            "EnemyInfo_Sweeper_Neon_Taser_Red" to
                "a86164f1426bb5e8795bc1bd3b0c41cbc04e6ca3954daf146e0ca2bf1c0d7046",
            "EnemyInfo_Sweeper_Neon_Taser_Yellow" to
                "3a6ac3a649b33f4cd271202415393fcd49ab33643d3f9162b86aab9563d88718",
            "EnemyInfo_Sweeper_Unarmed_Taser_Blue" to
                "7af3814ec462cce97e276c3d577d62991b456009be0d2f9da9128fb226dce680",
            "EnemyInfo_Sweeper_Unarmed_Taser_DarkBlue" to
                "97d8430a349cc1d2c04eb6d1971674a2db1d469ef0439ef1f257958b87b51ab8",
            "EnemyInfo_Sweeper_Unarmed_Taser_White" to
                "fc618e4ac822d3cba2a7d28dcd08feea64f2b3fdaafa74b5923750ac48fdb2fb",
            "EnemyInfo_Terror_Barbara_Yustina_MG" to
                "c31742f2cee84c57bf0d4631a3e39f180b6ccb62595e764fede8c6e560ca57be",
            "EnemyInfo_Terror_Droid_Mimesis_AR" to
                "e26ccda6817fe05fd32e9d55dd412c5c90df6c439cc78e55bb42fa3f15ea42c2",
            "EnemyInfo_Terror_Droid_Mimesis_RL" to
                "080f4e69097756851aa216bd462b329fd9b81d632a6d6029a168adddfa8ddfad",
            "EnemyInfo_Terror_Droid_Mimesis_Shield" to
                "b8b710aa87934f217cdd43b2860c5dd8d563914f33fe6c094e7cde90bee51f70",
            "EnemyInfo_Terror_GasMask_Arius_GL" to
                "b88fec1c798bf1352a7efffb214243add8962342666693d169254b54e0a4e272",
            "EnemyInfo_Terror_GasMask_Arius_HMG" to
                "d98bfc083e9a2c0fb4ce2d66ca5b01dedbb5dfdb2b0d543acd2eb642150be9be",
            "EnemyInfo_Terror_GasMask_Arius_SMG" to
                "4456b55a178f88cad12816e1ba54466957deb9813b7464d5d18901b20b59e68f",
            "EnemyInfo_Terror_KumabotPapa_Slumpia_SG" to
                "8447f2dbf6f011e6ba612f3b4f653ad765337ade711dbaca4e2753701dcc47db",
            "EnemyInfo_Terror_Nun_Yustina_AR" to
                "2f070d5f65b00ace744e80d1b9460e09a4b8c28a48e3ad0c9450468982d9ecd4",
            "EnemyInfo_Terror_Nun_Yustina_SMG" to
                "163841a5bf426f95db3bf86512e6261a8ac075e9e03f3169d5b1ea6313d88213",
            "EnemyInfo_Terror_Nun_Yustina_SR" to
                "5c55052a550b1a5bab445362f5e25b6aa9a5ad4fa8573b13730a995079b4bcc0",
            "EnemyInfo_Terror_PowerLoader_NoGroup_Vulcan" to
                "0106b7672483542da0d8a90181eaa80959d3e87d7ad81600e9f743687f2176e9",
            "EnemyInfo_Terror_Usagibot_Slumpia_AR" to
                "5197c54c25aeddf14c78c1be3f0862633efe733cf4f9fae22eedef38cc9093e1",
            "EnemyInfo_Terror_YustinaSwim_AR" to
                "01d09854c7e09ebe4ef251d30bd450fadccaa43d3262355e730d2ec2b879f1d8",
            "EnemyInfo_Terror_YustinaSwim_FT" to
                "ebc33bdfd15e8bbc6d2e81b4fcc75984bc5f3ed82f76d9ac702b04f9cdf9b775",
            "EnemyInfo_Terror_YustinaSwim_SR" to
                "9a61e6583045d2d179b01907af2672e94bcd977faa6af3fec539f10ea2b43efc",
            "EnemyInfo_Tomoe_SR" to
                "5efc1294ce68a802504b4280e7abdd7e5cb8f4062b2a23eca345fa4d4b0fe728",
            "EnemyInfo_Totem01_Valkyrie" to
                "c6f9d8f1c5041a39c72ebb08d794702b58ca900a789d94b91da16307d7a25493",
            "EnemyInfo_Totem02_Valkyrie" to
                "d3eae21d3410b00a67f0b8c58abd933c68511babf35954751b4843d082ee13ad",
            "EnemyInfo_Totem03_TimeAttack" to
                "3f125b89e74d8aa9536e86dfc50aca42d92569e0b5faefe68b9676f5c12326f1",
            "EnemyInfo_Trident_Odysseia_AR" to
                "2e6a66665e871998a856f1eebd7a390fd6764b603f096ce51a244b1aee751dd1",
            "EnemyInfo_Trident_Odysseia_SMG" to
                "a5c94b4778f9199ec55c83654ae609a02001b0d765188c72f8cff52d59081df2",
            "EnemyInfo_Trident_Odysseia_SR" to
                "4dc7e1ac29aa4a9e4f87954eeeb4a041f8390e9fd2080ed3633b5c85d3064dbe",
            "EnemyInfo_Tsubaki_SMG" to
                "5a2896d690014caa4f0d79bd61b9a9f53e9dabecaf7c454300075e4d0e37b394",
            "EnemyInfo_Tsurugi_SG" to
                "4f41192857c94ebec11a5440a6592f4aa0ccc3f0b2040bd7fd6335cd7c98076c",
            "EnemyInfo_Usagibot_Slumpia_AR" to
                "461928787eb8df12876f96a880fc92cee3e5bcd5ed296e6f1084c58a81da0efc",
            "EnemyInfo_Wakamo_SR" to
                "c4d98b29089b677c9807e37ea85a27a21f2d9ceaeeb00da28597764375167b39",
            "EnemyInfo_WhiteRabbit_Millennium_Cat" to
                "96de5e3e37d99f7044530dfd6793f8ed7655c314a70a9f71a00874f3f64fefe5",
            "EnemyInfo_WhiteRabbit_Millennium_MG" to
                "da9d7e3bad7ba79402b3c1c6244ac21a9b0446248f4f1b0ff8dcced3dd43ab56",
            "EnemyInfo_YukataHanya_StreetGhostes_SR" to
                "f55878d83935f8a64d350983e33f47de4377f33a688b04a897712ed700538f7f",
            "EnemyInfo_Yukata_StreetGhostes_MG" to
                "f21ac09affc20110cf9ebe26bfeef51a4dccf36501140803b2d61965c9e2625d",
            "EnemyInfo_Yukata_StreetGhostes_RL" to
                "d74db96f2a9816c4f92699b7aa4a1e7820f1a87f2f7b9fb67e54a55b66a6ecaa",
            "EnemyInfo_Yukata_StreetGhostes_SG" to
                "dc8928a14bd0985e4438b83b00ed4062f7189762a9646a2756492ebffd696dc6",
            "EnemyInfo_Yuuka_SMG" to
                "260dc27e4e30e876bb26db7fb14548e914809aa715f054c6e2090ad9e5fd6369",
            "EnemyInfo_Yuzu_GL" to
                "1fafa8d95131598a56b83c2e5e01eb48aa1a7838d57859a2150a9bdf2a74cb0c",
            "EnemyInfo_Zunko_AR" to
                "8f8a0744420f69af7cd6c56f51260629e4aba1462f48f46709cbe9d4e8f7eb70",
            "EnemyInfo_reizyo" to
                "bb3090c0c5d03a9615ffd3cf1f112fcfbe84fe88c9742554d8d9ff0cf3318430",
        )
}
