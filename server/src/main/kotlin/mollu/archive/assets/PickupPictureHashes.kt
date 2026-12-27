package mollu.archive.assets

/**
 * The SHA-256 of each official pickup picture (spec 11.1 "Pickup pictures on 내 모집 기록"), by its
 * file name: `<notice number>-<first pickup student ID>.<png|jpg>`, the banner's pair in our banner
 * data, with the file type as posted. 171 banners of 63 notices; a rerun may repeat a picture, so
 * two names can pin the same bytes.
 */
object PickupPictureHashes {
    val FILE: Map<String, String> =
        mapOf(
            "1595610-10010.jpg" to
                "d77e585a53d67e777afa641cb94875d966b098ad342d8729e412b6799bfb8af3",
            "1601006-10000.png" to
                "1f9b06f984daa69db3f616b8c172b6d03696bb50f7de2db73299d91878e22e7a",
            "1601006-20003.png" to
                "23b5a625c8d36e4cdc062dac50c373458561a4fae8abd0c5d939f0f179016d24",
            "1613526-10016.jpg" to
                "6d70b1734eaf17a83c382efcfab9a035eeb819366a00d5717b2e7357414255e1",
            "1619687-10015.jpg" to
                "1d59e14770ccb98619cb27dd25d3e9798078645d96c837aae553de72058c8a38",
            "1619687-10018.jpg" to
                "076f022a9e3ecf4120e0ace5bd05786c13e2a46152f3c633d41662cfa3686187",
            "1631587-10019.png" to
                "07bceb5ef28c1853a25509b63fc7e507dbee12f63506a4fe813287d343f3eb00",
            "1631587-20000.png" to
                "6b08ae3f45cfd9156af802db0261d5f695349109bc56782afcbd319534280f74",
            "1637822-10003.png" to
                "1888cc2ef5acbc9d6b7be808c808d3ab8c311f35400d948e4e83cc0a6dd00da8",
            "1637822-10020.png" to
                "e87bdacea0079cfbe656525c7dac2b028bcbe0740443a46e21ae1fcfeaff1a89",
            "1648246-20005.png" to
                "5bad47c497773067d83488519e2d6ffadd27f3a14f30190ac44e8a23c6832158",
            "1688204-10024.png" to
                "b7eb974daff4ff8adcf7d8280fa3e3baf07198894b245502c8eaf6d972dca046",
            "1736489-10028.png" to
                "2c0e5d7d42a13771ba1d6e3a088a2faa6838b226a83da9733fca7afffd7ae847",
            "1749893-10029.png" to
                "ab3c71af2714fef6626512abaa1c33b5fe75214aa3acd4b7e4b39b1c90110801",
            "1810336-20010.png" to
                "1ee37f0c6be3582132f79cdb9259368b153f1f0aaee857f0c34a6ca519208d45",
            "1837760-20011.png" to
                "49e06e67bdb0feec3b17edc9d716b2ac8d15736ab0b968ff8a2568ac3006f14d",
            "1862862-10033.png" to
                "8aeee742d00a728ada1a25548b8a1699f719cdfd65467a34111ce7252937e073",
            "1862862-20012.png" to
                "96063bf83c0a583987ce9c8221e92099de1a79e3880256b723d290a871dc7806",
            "1862862-20013.png" to
                "cf18171630dea65a0fbb56e3df79965e2d9ed6ae5b31c87b31b281bf75b045d7",
            "1875864-10002.png" to
                "71bed7bb727c3ef8a3c514c6a31309f1588e6feb7513f44fc0e8d36e53617b2b",
            "1875864-10020.png" to
                "57a5879f315691f2c5adbe75393178efc0e1267799265b72fd94bec190894233",
            "1903500-10006.jpg" to
                "97fe5233490b8e69b110959dcf71de6f2fe5937326ec1c38ee191acfb3226492",
            "1903500-10016.png" to
                "ce9f24edfb8343ef1d2db1f05ea1782aed449407c5653760c56d30eab6258c26",
            "1915817-10013.png" to
                "18f15b52de3bb864c5238a156616e685c1b9ab19601b36a879d408b0b1f23541",
            "1915817-10038.png" to
                "c9b8226802d6dd9c2960daa667d0d0a4aa723244ea44eee061ea9f1eeac6352c",
            "1915817-10039.png" to
                "7dcd7f099964d6817e1890820634615393c493f4bb436b665e208eb2b6915fb5",
            "1915817-20014.png" to
                "eea5a86e148aeaf5471a894b232dd45299948250a63dffa4a628fb0365e30c10",
            "1939401-10018.png" to
                "6404a8b636f76fec874c87953a97723ac989766388d24f96f784aadf50526459",
            "1939401-10040.png" to
                "66e82993f3ea73811a80222760145736f49f87e5b5a2dd246ad7ff46561a6702",
            "1955754-10041.png" to
                "3ae859f4858c88ee98b3910df19530b97a82d029c4d54a70662e1959686b49b3",
            "1955754-20017.png" to
                "b5beded5a30e9f43af0716ed1f9d135b00d136e65192062050acda2bb6bac5d5",
            "2092440-20000.png" to
                "5dd1f2a0aa4d94814ae493249db49a8f13de2e58acc9ff6e2f754dceca852b93",
            "2092440-20008.png" to
                "1bab521f7fe19d1516597b79fae94dd9b0131c5e0c19b3a714f678fe33ba7ee9",
            "2114861-10007.png" to
                "e0edbb9f05407beb41be2604100106f7f35d9a35e3af07f661afd5a3878dbbb9",
            "2114861-10020.jpg" to
                "acace0f69b72707c3a98db84516f16aa587e69b8028e68ec8015378537186185",
            "2144285-10015.png" to
                "853af776b86e3261f0dee26c18d0795ca27f3e3f0fb403e4b82255dc83708a67",
            "2144285-10016.png" to
                "9289bee13342f27b48d2b4b482ec53e34dce174a46608f47a6743e252bee1036",
            "2144285-10018.png" to
                "781f782545c7251d37a6cb92e899bc31a0f1e8c9717d594e40083318a16084fb",
            "2201328-10058.jpg" to
                "e883086e312a1b3a53e8aabcf77b8fc61cbc99afe399e6f99651e58b2c360839",
            "2201328-20012.png" to
                "ca022c6b78444aa51a02668e534fdcc442f273d69aa8729d12acd54e7c8c81d1",
            "2201328-20013.png" to
                "75a7de0bf14bffe9ee07e93161b3a093ba0077dc0d4ad022f7387d2832eecd37",
            "2272620-10019.png" to
                "c120a8ee3d65fb4af23a53606770db19ea62c0a71428be5a59d324f3c65d5c04",
            "2272620-10024.png" to
                "f315202734430f6c6fa45595c723117fb46ab5fe61c835f5e0e42c72da42e0f8",
            "2288918-10014.png" to
                "749c5b50de18c6dd54940f63edeab16ddc6a18fa1dff7eb7581f1eb3a899f08a",
            "2288918-10034.png" to
                "b12ac1a2fc9d234e1d0117bb0a21b4dfcab15c9ead48f1b52dbb7dfedc475a44",
            "2304387-10017.jpg" to
                "4a9cf64ce6b88240e47638b97ad83206b138548eabace4f852f730b95a73ad97",
            "2304387-10037.png" to
                "72ed16e7f4d92f29f0b7664fe284b6d6844330d5d58db9aec1d61da9c2357ce8",
            "2332829-10021.png" to
                "13b7519b0be9b0d1fa552061d666cf83f448d37af4e88d589cb8d80a2c2bad56",
            "2332829-20004.png" to
                "3a2f609f559a4117bf0d15b2de97a2ea73b2263b1a4f188c768401059e975778",
            "2332829-20005.png" to
                "04885d3aef072090e47855d876a4c8acfb446970f9771e377ef4e36bd6838b92",
            "2404345-10038.png" to
                "8549b30376c0b3d05188eee87b6c004ccf0b5f126f5224df8aed0c4ebb0a0c72",
            "2404345-20014.png" to
                "3f85a79382d0edc436fa0b0aa6220288757add8bfcc03b2f974efefec644b878",
            "2404345-20026.png" to
                "22ceca9133f62b10278faacecf57ffc449d22babc5cd66690ebdedc66c0ef107",
            "2442394-10039.png" to
                "8e0eec0e37f8903de7764b90da8a9cb6c911d19a18b648a8cb6993b9386f202d",
            "2442394-20018.png" to
                "ae5740eb934a1c16e8b4cb9128a3526eda7038d055da75cf23c569e99f27ba28",
            "2462784-10022.png" to
                "680287fff9cebf9ea45bcc5b0bee7568fefafb4cb7c0fe18a61029971e81b82a",
            "2462784-10023.png" to
                "016e47d31023db2c9fba05fe613b9e0710c8dcfd3250327433b6056c1c5c0748",
            "2465645-10025.png" to
                "e714494786f0b0539781c6a3dde42e73487677f6823559881a4a0a39bb595751",
            "2465645-10050.png" to
                "bb3cd01a4a479b36f9239e963750525ef2db98edf603db1e987205697ac77945",
            "2465645-20006.png" to
                "d40f7d34388778d79fa830c849ce3732039408a8ece970bd2600254a987b4f4b",
            "2479172-10001.png" to
                "30f447ac712b70ca9c34291b8bb61dc9574d30a35be8298c6c952509db1ad27d",
            "2479172-10012.png" to
                "eaf16c0c9ca8b1fa5be4de2bf154dd2e39bd71bf44b093a853ec181565e71c10",
            "2545904-10030.png" to
                "991de643f0ccc5f1449d7ddee6c843e9626df2c6870345e231b09f68523ab050",
            "2545904-20009.png" to
                "78c6752f977cfcafab8c2b87b8b204e4567b75aea9e1e8ff73685f7c46e774f1",
            "2545904-20010.png" to
                "06d636bd5b5f72fec11c81e139a15748fb544efd9d7a0704f5a6436f1f757b6b",
            "2545904-20031.png" to
                "da9237a1c128a0e9ee027914e8fc9e0777164452862d2369aff37259762a708c",
            "2549766-10035.png" to
                "c272e2bcf72dc16f90b6ed188b5c8474e9553f2d7103a1f687ec7a2c72ef464e",
            "2549766-10036.png" to
                "7b2f6ae9d79800a6eb286c26c20e34dee9ac843d95f1fe9cb629f66cf23905b0",
            "2549766-10055.png" to
                "4aae9bc9f584de3184561986e526e93865fc3a1529be1d57cc05898540e86da6",
            "2549766-10060.png" to
                "f983701a59d92ffca6c35d6bc450dfa6acc8e263aad598ee8cf1fde6d9104ef6",
            "2566079-10081.png" to
                "f5d041f8622ececbb67fc779a8c81692700e6fc085e53d4a50abc399aa48b965",
            "2569877-10011.png" to
                "f85f297f3dde6292608514e006d824a74738257729c8ceb5da933dd1c85eae61",
            "2569877-10048.png" to
                "be4e34f71b9a96113b95c4c1129abe92b9bcd2404a9cfcc3f2b27178cba456a3",
            "2569877-10050.png" to
                "0881f2e0385f8145a9040ebb3347f17b096ee4cbd8879ae4d497178a4d6db967",
            "2569877-20017.png" to
                "d8614567255e98a36ed7af12aa80fbe108e551a0c7a885ec5fd3cf7a81b04bd5",
            "2574001-10082.png" to
                "549c614f016ae9b8fee5d7af52ca603abba6bb1d8e241c2a90e370d6a91e3c0c",
            "2574001-10083.png" to
                "65197672b81c64de14255d5fb138e2b79e76630674f403dee935e0118f89985d",
            "2597606-10031.png" to
                "09b8e8d5a7fbd0a39ff0abb84fee7fbf4e18cfed7ceb7e9ce624fa3e7cc4d6f0",
            "2597606-10032.png" to
                "a1d13bff9541f934c840145ad96b3330b62e2c6c9be8dab8e086007dcc6eff5c",
            "2597606-10064.png" to
                "ea11a356da7813274d0d72b86b3dcb53241a73fac0e54a6b15736771657fceef",
            "2597606-20011.png" to
                "7a8b7337663ee36ee3e07a451b2b4015c881c25d695ce1115f98bc8289979ab5",
            "2597606-20025.png" to
                "44480426a29b78a69198a8dc5cc698a027a39049172d3bffb127a8f00a81655c",
            "2597612-10041.png" to
                "48bb0c6bfd14a7e40239062e6606ad88da76e7cfa7f7bdf4c6acd247ebd12c60",
            "2597612-10042.png" to
                "37d605047a8b658112bd39f9b63f99e3cb58e65833912904d8f5cc394e0c265b",
            "2616916-10058.jpg" to
                "936ae0cc17161eded7293dab2fc081a2d3862914b6848e6692f95e4de55f72bc",
            "2616916-20012.png" to
                "95c2c773fb7b7cfb0f0bf4726fdc748e75db9d2c2c7c24671a674f5659baac30",
            "2616916-20013.png" to
                "76427960b16aa335830575eeec8bed6703b015b821f6850a4ea57f0e15b105fd",
            "2631748-10035.png" to
                "f9fecbfb29ba9f5cc53c666858ca5e9aad32460873d324b3598f67e7e6f7d3ea",
            "2631748-10036.png" to
                "4cc41f12f01a77e29f6f94986556dd7ebf59c733a7c5b40a873245d70e657262",
            "2631748-10061.png" to
                "c92c5f787497123eac876618d0029f5b914cd54bcf30f307cb3c0e600d735015",
            "2653833-10029.png" to
                "deff1f02beebd15fa464e948810f79256e80bfb62eca65bc7c1fde5c8aaffa6f",
            "2653833-10049.jpg" to
                "7328be109b5221871d328828cf3313b58686cc2f487f04c0c93b75619cad7da8",
            "2653833-10068.png" to
                "f645d53e633e92a5b7c4fe6d9210b758d40d073f45753a75e187ed0c7ece3cbd",
            "2653936-10062.png" to
                "0df377de6841d225f3c6f7f5a30471f57dec1cfe5a78525fe55edeb91135040d",
            "2653936-10063.png" to
                "57cdeeb66df9d7351f37ec1a734acd5af5c66b1d104b073923bf26bfb0721661",
            "2653936-20024.png" to
                "9eb954de6d8681397e49b31a8041525a61e27be3c55842aa1a5be219b4101c21",
            "2675726-10040.png" to
                "9e0108712704b60cc5067b34202cff927e9e18132c7426770f0e6b257641afdc",
            "2675726-10065.png" to
                "31f5607eabd11fbb13e575662b5654577761b4d4117ffc606f163b8797746a1d",
            "2675726-10093.png" to
                "54fd4e8b0a8a2c27afc59b5d234ec54cb8f9eb9c37b95a9d85d6a5b4a1818193",
            "2675726-20015.png" to
                "9a0865d63f77cf94d05f1416866e1e140c4d696ec70df64e13200b76dc262001",
            "2690646-10043.png" to
                "e46595a78bf45c1c43a856fbe26f8163d13104231950abd284cc548bae957fb9",
            "2690646-10044.png" to
                "853645434f8522d685c5817be0b7ac309eb9b9ee7d2b77a1c3a9d8e8cf46ddea",
            "2690646-20027.png" to
                "d21c9564e63c1bf371688ba6d6f4bffe25c055d8d43cc1edb6b19c1d5bfcd33e",
            "2690646-20036.png" to
                "5978d85b7ad403e786abd36d802506c6d89838468caa4382e7a5b01418e19665",
            "2698186-10046.png" to
                "bf32f30ee600bcae4c372d7aa765cdb1aeeb02cb6f6bb714bf5d7073b15eebc9",
            "2698186-10047.png" to
                "d99f2c87e5060734ffca1b4ca98052427f28cde2dc228a10f300c3b560efcc23",
            "2698186-20029.png" to
                "d5f6be331968e95472ac30754ded4ed4edf4ca74c3d96ed357e26e5c1d7dae9e",
            "2712397-10004.jpg" to
                "d36a46152450b3fca815a5e4faf377300cba5af056f729d84a4ea61755aee12d",
            "2712397-10005.jpg" to
                "9759682c21fd211bce9691265efbf756585a8b20f1b1106d42074f6bad22dc4f",
            "2760941-10021.png" to
                "5b66b10678762746a024302fd9da6d2f5af119f457769f1aba8b376e541394a8",
            "2760941-20004.png" to
                "569cf745f36901e2a5f8861de904a5c855bf65731e76d453ff8ce0d2ee56c236",
            "2760941-20005.png" to
                "75a2995ee2a42ef21f83519dcf2d2571a14d7744f8ed0e0b4256827df4c5bc4c",
            "2796818-10081.png" to
                "54333fe8bfe177bf95cceb6369d147da2a0af225a03400af27ef4c13e630c2de",
            "2796818-10082.png" to
                "9845650beef1066d3b3d4526c9617c842975789246cd5b749e4c23f9e379a575",
            "2796818-10083.png" to
                "09822d0d533b92263170fe84580b92ae3218212f7372b8f0ad5c512847e4f57c",
            "2851469-10036.png" to
                "2f995be4d2351792234a099ce7ebb5d5756cebfd9c7294ba6e3d953bc0e4211b",
            "2851469-10048.png" to
                "74a35b4371d8ef4ef7734bc944077219d87d479bfcc572768e11aad00235e6a7",
            "2854707-10022.png" to
                "2b751b1981f60b2f144ac5076eb7e08f2b22a1391f09368f5108514395680374",
            "2854707-10023.png" to
                "4be64c30d64f6ebc51097fb082516e83b2d9d9be77b8f776a0a8acdc7fa18bf6",
            "2854707-10024.png" to
                "df177abe725d6873970e2c4f9c36d1252fbc0aa35c5275c44720a6ddab3d9881",
            "2924466-10051.png" to
                "ce4526ed3624652c3bfa1cf00c4a92d94df707088ecdb1a416aa45b8a187deb7",
            "2924466-10052.png" to
                "73b1aa2a4083b1c565f2e2a67da374795fb6182938c717f5d027852268fb0dd4",
            "2924466-10053.png" to
                "cd8d3452b5ae2a7b3cb7cd35c4bd32e37969e5e7e9e7cb3a21ea8ebb1ad0d4a5",
            "2924466-10054.png" to
                "e61943eef9972cec81a06e34fb7addf21aa0fb00dcca20fb21d74fe47f8b04ea",
            "2924466-10076.png" to
                "974bc37a82d7d0213a1fae36dc2a7a587954dd5f91aabeea08c562c16394ce64",
            "2924466-20030.png" to
                "cca15746aabae80e3b8254bae3ec5c567407d2fc7038f104847374e2983efdcf",
            "2954602-10031.png" to
                "823f8411bb1db01179f618c5904832b095f76102552f4e2c468745012530a006",
            "2954602-10032.png" to
                "0d581187461b7d075748f4f264751b251e266d92b94f654963c9937e447b6d63",
            "2954602-10064.png" to
                "7637aa466a902acf53b4e34993cd1b9f368e87c3780b23c28f62f3d7cebe04dc",
            "2954602-20025.png" to
                "437bb908600c2d605261b6afa223f2cabbefc85e3c1c7a83bc4fc27e8e50cae6",
            "2954610-10066.png" to
                "bfda9d68aac7051d876924b31d2476ec08aca02c4793c6d28c156135e8c8f883",
            "2954610-10067.png" to
                "eecc31250b1ded84e4e376c778cf608ba4aa7d454424fe36cc07481b433a3bd1",
            "2954610-10094.png" to
                "daea3651d031ae4235332ac540ffcfb93c2d266e0859c8dc116826ad289a1cd7",
            "2954610-10095.png" to
                "de81650c882d82bb5032601793f55cb9d74587c79d59af5240af7abfb0560633",
            "3099028-10056.png" to
                "193aac192224fbceaec0f1d8a36ca44a4f7ea0c337adfb19854f1c5992a85b29",
            "3099028-10057.png" to
                "44230775b85175c4415a8d9864e670abc63e47ba20d8af0721a6255adacb82e0",
            "3099028-20021.png" to
                "ee23a29de46a31c725c70873b17002bd5865af8f6bd80b7b585512dbefece4e9",
            "3099028-20022.png" to
                "602a3fe998d1320fdb8f609c649d912643629915db84e21183c6745fb7a76c7c",
            "3099028-20034.png" to
                "6d63c5db1813f6e702854031affb4fffe929f91d3986a88b228e2dedd236d76c",
            "3099028-20043.png" to
                "39675a6a5e1f01da7838646d0f7781a39c8746a217fbfdae7ffc9f17b86e7820",
            "3127696-10069.png" to
                "5448e7b7c5e39b96b335e9d66f85fcdc764838ca47a6fc3fc5d3ad744f550274",
            "3127696-10070.png" to
                "783a46d46bcfb795ea1922282775b349e312d09a5d207e18cba04a449758ecf2",
            "3164515-10042.png" to
                "37d605047a8b658112bd39f9b63f99e3cb58e65833912904d8f5cc394e0c265b",
            "3164515-10048.png" to
                "74a35b4371d8ef4ef7734bc944077219d87d479bfcc572768e11aad00235e6a7",
            "3164515-20017.png" to
                "1b94400672eaeea4388f4d4fb0bcffa8174d4c50988da5f7574b3558e51c7af3",
            "3185805-10119.png" to
                "07af7846d4279b3cd581c9e666b59f058597bba94524257111c520022ae7f052",
            "3185805-20046.png" to
                "fc88af5d8fc229bdb476a15dbb8c323170d05b5dc5ed07febeb1fac4c6d541ba",
            "3273595-10046.png" to
                "aeefdfc6742813cd16a5c9ddc7f13c3471e99860de27c48ad6818cf1038cfa6a",
            "3273595-10047.jpg" to
                "7a15a1c70b162dac021f88c2d0514535e0fc64ccb80f80e65dcf4f80108a4124",
            "3273595-10081.png" to
                "54333fe8bfe177bf95cceb6369d147da2a0af225a03400af27ef4c13e630c2de",
            "3273595-10082.png" to
                "90e025b1b63701ba62845f5b9029d5b6409a58b68ca440866069f74b0b2992ec",
            "3297120-10071.jpg" to
                "1025fc03fe0f87f925112f8a9864c66511c43d8d8bb8c52b99b396654b74cefa",
            "3297120-10072.jpg" to
                "8cfb90574e8b49ecf8aaaa0d5903847e5d217d1a80c0c5717e407f72e5bc39fa",
            "3297120-10097.png" to
                "397bb3bb6bea17c52b7a2a874db73d0631db14e8db4160da7009a2760d1dfcc2",
            "3332068-10062.png" to
                "77b92ad3d6b8a88ae3df155fdf880f8749263c5827d2c80e43133a91668729d2",
            "3332068-10107.png" to
                "81d1bc950ab57b167b605ba3c4d9541d599ccdf79790542e64f49fd465b0dd6b",
            "3332068-20023.png" to
                "f3a465c6887be1e8711ebe843fb38a84f692e6157af6d17bf115cc1abd4f9c7d",
            "3332068-20024.png" to
                "46933d35975c9ec84c5a7c4f98102fb41228008fba72f2ea9ccd8463ff500fa3",
            "3387117-10022.png" to
                "2b751b1981f60b2f144ac5076eb7e08f2b22a1391f09368f5108514395680374",
            "3387117-10023.png" to
                "4be64c30d64f6ebc51097fb082516e83b2d9d9be77b8f776a0a8acdc7fa18bf6",
            "3387117-20029.png" to
                "d5f6be331968e95472ac30754ded4ed4edf4ca74c3d96ed357e26e5c1d7dae9e",
            "3408879-10058.jpg" to
                "936ae0cc17161eded7293dab2fc081a2d3862914b6848e6692f95e4de55f72bc",
            "3408879-10068.png" to
                "f645d53e633e92a5b7c4fe6d9210b758d40d073f45753a75e187ed0c7ece3cbd",
            "3408879-10073.png" to
                "5ecaafa325f3283b3c7f8426f65e5ca59fdcaaab21b7ef953b5328963ec45da7",
            "3408879-10130.png" to
                "1b56f949bee8ff39f2445e86e4d01af6f906eec5253987e00e1a3aaaf5cc0bfb",
            "3408879-20028.png" to
                "3dbfee08fa891b56ed9aa174c5b626a8049e5ecbb92023266d96d02dcb35427d",
            "3544230-10088.png" to
                "fa54231d4b7efa1426e128f8ca347ba7770539d44251df77fcbba21236e3f180",
            "3544230-10089.png" to
                "cb8b118ff0e86c5d8fd109dfb9a5be43dab46de0e3a97b30ea2685d484364194",
            "3544230-10116.png" to
                "3a4fa34c04219350e81f51891ceeb52f73b77b9d668500802df8c406566e1ec9",
            "3544230-10141.png" to
                "e91b8360f220ea0d00dc0fa084fce97a5376fe363a2faf20b9fe0ccc89b89e4c",
            "3544230-20059.png" to
                "786186bf5e711af712004db6d948559e79caaf9b70a7629b2749638c39b57a89",
        )
}
