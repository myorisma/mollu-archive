package mollu.archive.officialpicture

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress

/**
 * The inside addresses the fetch step never connects to (plan section 4, "Inside addresses are refused
 * twice"; the fetch unit's `IPAddressDeny=` is the second fence). IPv4: 0/8, 10/8, 100.64/10, 127/8,
 * 169.254/16 (the instance metadata), 172.16/12, 192.168/16, multicast 224/4 and reserved 240/4. IPv6:
 * ::, ::1, fc00::/7 (it holds the metadata address fd00:ec2::254), fe80::/10, multicast ff00::/8; an
 * IPv4-mapped address (::ffff:0:0/96) is checked as the IPv4 address inside it.
 */
object AddressGuard {
    fun allowed(address: InetAddress): Boolean {
        val b = address.address.map { it.toInt() and 0xff }
        return when (address) {
            is Inet4Address -> {
                allowedV4(b)
            }

            is Inet6Address -> {
                when {
                    b.take(10).all { it == 0 } && b[10] == 0xff && b[11] == 0xff -> allowedV4(b.drop(12))
                    b.take(15).all { it == 0 } && b[15] <= 1 -> false
                    b[0] and 0xfe == 0xfc -> false
                    b[0] == 0xfe && b[1] and 0xc0 == 0x80 -> false
                    b[0] == 0xff -> false
                    else -> true
                }
            }

            else -> {
                false
            }
        }
    }

    private fun allowedV4(b: List<Int>): Boolean =
        when {
            b[0] == 0 || b[0] == 10 || b[0] == 127 -> false
            b[0] == 100 && b[1] and 0xc0 == 64 -> false
            b[0] == 169 && b[1] == 254 -> false
            b[0] == 172 && b[1] and 0xf0 == 16 -> false
            b[0] == 192 && b[1] == 168 -> false
            b[0] >= 224 -> false
            else -> true
        }
}
