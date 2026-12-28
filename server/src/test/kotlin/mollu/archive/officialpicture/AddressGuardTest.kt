package mollu.archive.officialpicture

import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import java.net.InetAddress
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Plan section 4, "Inside addresses are refused twice": the code half. Literal addresses, no lookup. */
class AddressGuardTest {
    @ParameterizedTest
    @ValueSource(
        strings = [
            "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.255", "127.0.0.1", "127.8.8.8",
            // The instance metadata address in IPv4 and IPv6.
            "169.254.169.254", "fd00:ec2::254",
            "172.16.0.1", "172.31.255.255", "192.168.1.1", "224.0.0.1", "239.255.255.250", "240.0.0.1",
            "255.255.255.255", "::", "::1", "fc00::1", "fdff::1", "fe80::1", "febf::1", "ff02::1",
            // IPv4-mapped: checked as the IPv4 address inside it.
            "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:10.0.0.1",
            // IPv4-compatible with an inside address, NAT64 and 6to4.
            "::10.0.0.1", "::169.254.169.254", "::127.0.0.1", "64:ff9b::808:808", "64:ff9b:1::a00:1", "2002:a00:1::1",
        ],
    )
    fun `an inside address is refused`(address: String) {
        assertFalse(AddressGuard.allowed(InetAddress.getByName(address)), address)
    }

    @ParameterizedTest
    @ValueSource(
        strings = [
            "1.1.1.1", "8.8.8.8", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1",
            "192.167.1.1", "13.124.0.1", "2001:db8::1", "2600:9000::1", "::ffff:8.8.8.8", "::8.8.8.8",
        ],
    )
    fun `a public address passes`(address: String) {
        assertTrue(AddressGuard.allowed(InetAddress.getByName(address)), address)
    }
}
